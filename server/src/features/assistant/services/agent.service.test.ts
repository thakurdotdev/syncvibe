import { it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { assistantPlan as runPlan } from './agent.service';

const rooms = [
  { id: 7, name: 'Quiet', songCount: 2 },
  { id: 8, name: 'Sunset', songCount: 4 },
];
const assistantPlan = (text: string, select: Parameters<typeof runPlan>[1], signal: AbortSignal) =>
  runPlan(text, select, signal, async () =>
    rooms.map((room) => ({ ...room, regulars: ['private'] }))
  );
const call = (name: string, args: unknown) => ({
  id: 'test',
  type: 'function',
  function: { name, arguments: JSON.stringify(args) },
});
function provider(t: TestContext, ...replies: ReturnType<typeof call>[][]) {
  const prior = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-only';
  t.after(() => {
    if (prior === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prior;
  });
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests.push(options.body);
    return Response.json({
      choices: [{ finish_reason: 'tool_calls', message: { tool_calls: replies.shift() } }],
    });
  });
  return requests;
}
const noSearch = async () => assert.fail('Unexpected catalog lookup');
const signal = () => AbortSignal.timeout(5000);

it('lets the model select room tools from a natural prompt and binds music to the listener', async (t) => {
  const requests = provider(
    t,
    [call('create_room', { name: 'fun' })],
    [
      call('create_room', {
        name: 'Trip',
        music: { artists: 'Arijit', language: 'hindi', mood: 'romantic', limit: 4 },
      }),
    ]
  );
  const text = 'create group music fun';
  assert.deepEqual(await assistantPlan(text, noSearch, signal()), {
    kind: 'create_room',
    name: 'fun',
    songs: [],
  });
  const payload = JSON.parse(requests[0]!);
  assert.equal(payload.messages[1].content, text);
  assert.ok(payload.tools.some((tool) => tool.function.name === 'create_room'));
  const result = await assistantPlan(
    'Make a room called Trip with four romantic Hindi songs by Arijit',
    async (filters, mode) => {
      assert.deepEqual(filters.artists, ['Arijit Singh']);
      assert.equal(mode, 'exactArtist');
      assert.equal(filters.limit, 4);
      assert.equal(filters.mood, 'romantic');
      assert.equal(filters.language, 'hindi');
      return [{ id: 'local-only' }];
    },
    signal()
  );
  assert.deepEqual(result, { kind: 'create_room', name: 'Trip', songs: [{ id: 'local-only' }] });
  assert.doesNotMatch(requests.join(''), /local-only/);
});

it('returns plans for device actions and drafts with no provider-generated IDs or message content', async (t) => {
  const cases = [
    ['Show saved rooms', 'saved_rooms', { name: '' }, { kind: 'saved_rooms', rooms }],
    ['Open Quiet', 'saved_rooms', { name: 'Quiet' }, { kind: 'saved_rooms', rooms: [rooms[0]] }],
    ['Who sings this?', 'now_playing', { detail: 'artist' }, { kind: 'now_playing' }],
    ['Skip this one', 'control', { action: 'next' }, { kind: 'control', action: 'next' }],
    ['Stop after half an hour', 'timer', { minutes: 30 }, { kind: 'timer', minutes: 30 }],
    ['Invite Rahul', 'invite', { person: 'Rahul' }, { kind: 'invite', person: 'Rahul' }],
    [
      'Pankaj ko co-host bana do',
      'cohost',
      { person: 'Pankaj' },
      { kind: 'cohost', person: 'Pankaj' },
    ],
    [
      'Can you message Sam that I will be late',
      'draft_message',
      { recipient: 'Sam', body: 'I will be late' },
      { kind: 'message', recipient: 'Sam', body: 'I will be late' },
    ],
    [
      'Share this track with Pankaj',
      'share_song',
      { recipient: 'Pankaj' },
      { kind: 'share', recipient: 'Pankaj' },
    ],
  ] as const;
  provider(t, ...cases.map(([, name, input]) => [call(name, input)]));
  for (const [text, , , expected] of cases)
    assert.deepEqual(await assistantPlan(text, noSearch, signal()), expected, text);
});

it('uses search results for previews and never creates an empty seeded room', async (t) => {
  provider(
    t,
    [call('search_music', { music: { likedOnly: true }, play: false })],
    [call('search_music', { music: {}, playlist: 'Evening', play: true })],
    [call('create_room', { music: { title: 'Missing' } })]
  );
  for (const text of ['Find liked tracks', 'Create my Evening playlist']) {
    const result = await assistantPlan(
      text,
      async (filters) => {
        assert.ok(filters.likedOnly || filters.personal);
        return [{ id: 'known' }];
      },
      signal()
    );
    assert.equal(result?.kind, 'music');
    assert.equal(result?.preview, true);
  }
  assert.equal(await assistantPlan('Start a room playing Missing', async () => [], signal()), null);
});

it('rejects unsupported, invented, malformed, multiple and sensitive requests before execution', async (t) => {
  const invalid = [
    [call('delete_room', {})],
    [call('cohost', { person: 'Rahul', userId: 2 })],
    [call('invite', { person: 'SomeoneElse' })],
    [call('create_room', { name: 'Made up' })],
    [call('draft_message', { recipient: 'Rahul', body: 'invented' })],
    [call('timer', { minutes: -1 })],
    [call('control', { action: 'delete' })],
    [call('search_music', { music: { artists: ['Arijit'], limit: 100 }, play: true })],
    [call('create_room', { music: { title: 'Hi', userId: 3 } })],
    [call('timer', { minutes: 1 }), call('invite', { person: 'Rahul' })],
    [{ ...call('now_playing', {}), function: { name: 'now_playing', arguments: '{' } }],
  ];
  const requests = provider(t, ...invalid);
  for (const _ of invalid)
    assert.equal(await assistantPlan('Invite Rahul', noSearch, signal()), null);
  assert.equal(await assistantPlan('Send my OTP 123456', noSearch, signal()), null);
  assert.equal(await assistantPlan('Play songs', noSearch, AbortSignal.abort()), null);
  assert.equal(requests.length, invalid.length);
});

it('keeps older clients in preview while conveying explicit playlist playback', async (t) => {
  provider(
    t,
    ...[true, false].map((play) => [call('search_music', { music: {}, playlist: 'Drive', play })])
  );
  for (const play of [true, false]) {
    const result = await assistantPlan(
      'Make a playlist called Drive' + (play ? ' and play it' : ''),
      async () => [{ id: 'track' }],
      signal()
    );
    assert.equal(result?.kind, 'music');
    assert.equal(result.preview, true);
    assert.equal(!!result.playRequested, play);
  }
});

it('recovers a direct play request during provider failure without retrying unrelated tasks', async (t) => {
  provider(t);
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('offline');
  });
  const result = await assistantPlan(
    'Play Tum Hi Ho',
    async (filters) => {
      assert.match(filters.title ?? '', /^tum hi ho$/i);
      return [{ id: 'track' }];
    },
    signal()
  );
  assert.equal(result?.kind, 'music');
  assert.equal(result.preview, false);
  for (const text of [
    'Play music and invite Rahul',
    'Send hi to Rahul',
    'Play my messages',
    'Play songs without vocals',
    'Play music then stop',
    'Find Tum Hi Ho',
  ])
    assert.equal(await assistantPlan(text, noSearch, signal()), null);
});
