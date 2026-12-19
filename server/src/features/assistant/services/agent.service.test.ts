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

it('tries an exact album when the planner guesses a performer for a soundtrack', async (t) => {
  provider(t, [call('search_music', { music: { artists: ['Dhurandhar'] }, play: true })]);
  const plan = await assistantPlan(
    'play Dhurandhar songs',
    async (filters) => (filters.album === 'Dhurandhar' ? [{ id: 'track' }] : []),
    signal()
  );
  assert.equal(plan?.kind, 'music');
  if (plan?.kind === 'music') {
    assert.equal(plan.filters.album, 'Dhurandhar');
    assert.deepEqual(plan.filters.artists, []);
    assert.equal(plan.preview, false);
  }
});

it('plans music and sleep together through MCP with one complete user utterance', async (t) => {
  const text = 'play Dhurandhar songs and at 10 minutes sleep timer';
  const search = call('search_music', { music: { album: 'Dhurandhar' }, play: true });
  const timer = call('timer', { minutes: 10 });
  const requests = provider(
    t,
    [search, timer],
    [timer, search],
    [call('search_music', { music: { album: 'Dhurandhar' }, play: true, sleepMinutes: 10 })]
  );
  for (let i = 0; i < 3; i++) {
    const result = await runPlan(
      text,
      async (filters) => {
        assert.equal(filters.album, 'Dhurandhar');
        return [{ id: 'track' }];
      },
      signal(),
      async () => [],
      undefined,
      true
    );
    assert.equal(JSON.parse(requests[i]!).messages[1].content, text);
    assert.equal(result?.kind, 'music');
    if (result?.kind === 'music') {
      assert.equal(result.sleepMinutes, 10);
      assert.equal(result.preview, false);
    }
  }
});

it('rejects unsafe batches before lookup and never sets a timer on empty results', async (t) => {
  const search = call('search_music', { music: { album: 'Film' }, play: true });
  const timer = call('timer', { minutes: 10 });
  provider(
    t,
    [search, timer],
    [search, call('draft_message', { recipient: 'Ana', body: 'Hi' })],
    [search, call('timer', { minutes: 0 })],
    [search, timer, timer],
    [call('search_music', { music: { album: 'Film' }, play: false }), timer],
    [search, timer]
  );
  for (let i = 0; i < 5; i++)
    assert.equal(
      await runPlan(
        'play Film and stop after ten minutes',
        noSearch,
        signal(),
        async () => [],
        undefined,
        i !== 0
      ),
      null
    );
  assert.equal(
    await runPlan(
      'play Film and stop after ten minutes',
      async () => [],
      signal(),
      async () => [],
      undefined,
      true
    ),
    null
  );
});

it('routes natural phrasing into structured message, playlist, queue and device actions', async (t) => {
  const cases = [
    [
      'Please tell Priya Singh I might be a little late',
      'draft_message',
      { recipient: 'Priya Singh', body: 'I might be a little late' },
      'message',
    ],
    [
      'Could you shuffle my saved mix named Road Trip',
      'saved_playlist',
      { action: 'shuffle', name: 'Road Trip' },
      'library',
    ],
    [
      'I want to hear Sanam Re right after this',
      'edit_queue',
      { operation: 'next', title: 'Sanam Re' },
      'queue',
    ],
    ['Switch over to my laptop', 'transfer_playback', { target: 'computer' }, 'device'],
    ['Please start my routine', 'local_context', {}, 'context'],
  ] as const;
  provider(t, ...cases.map(([, name, args]) => [call(name, args)]));
  for (const [text, , , kind] of cases)
    assert.equal(
      (await runPlan(text, noSearch, signal(), async () => [], undefined, true))?.kind,
      kind
    );
});

it('keeps filtered input away from the provider and rejects invented device names and mixed targets', async (t) => {
  const requests = provider(
    t,
    [call('transfer_playback', { target: 'named', name: 'Unknown' })],
    [call('edit_queue', { operation: 'remove', title: 'Hello', position: 1 })],
    [call('saved_playlist', { action: 'play', latest: true, name: 'Drive' })],
    []
  );
  const run = (text: string) => runPlan(text, noSearch, signal(), async () => [], undefined, true);
  assert.deepEqual(await run('Play on my phone'), { kind: 'context' });
  assert.equal(requests.length, 0);
  for (const text of ['Move playback to laptop', 'Remove Hello', 'Play Drive', 'What is this?'])
    assert.equal(await run(text), null);
});
it('allows device handling on a provider outage without accepting a tool abstention', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('offline');
  });
  assert.deepEqual(
    await runPlan(
      'Send hello to Chandan Kumar',
      noSearch,
      signal(),
      async () => [],
      undefined,
      true
    ),
    { kind: 'context' }
  );
});

it('restricts AI immediate-send classification to the private owner protocol', async (t) => {
  const message = { recipient: 'Chandan Kumar', body: 'I am running late' };
  const send = call('draft_message', { ...message, immediate: true });
  const requests = provider(
    t,
    [send],
    [send],
    [call('draft_message', { ...message, immediate: false })],
    [call('transfer_playback', { target: 'mobile' })]
  );
  const run = (text: string, owner: boolean) =>
    runPlan(text, noSearch, signal(), async () => [], undefined, true, owner);
  const text = 'Tell Chandan Kumar I am running late';
  assert.equal(await run(text, false), null);
  assert.deepEqual(await run(text, true), { kind: 'message', ...message, direct: true });
  assert.deepEqual(await run('Draft a message to Chandan Kumar that I am running late', true), {
    kind: 'message',
    ...message,
    direct: false,
  });
  assert.deepEqual(await run('switch to my phone', true), { kind: 'device', target: 'mobile' });
  assert.deepEqual(await run('Send my OTP 123456 to Chandan Kumar', true), { kind: 'context' });
  assert.deepEqual(await run('Tell Chandan Kumar my phone number', true), { kind: 'context' });
  assert.equal(requests.length, 4);
});

it('uses real MCP lookup results in the next model turn before combining search, transfer and timer', async (t) => {
  const requests = provider(
    t,
    [
      { ...call('get_music_preferences', {}), id: 'prefs' },
      { ...call('list_devices', {}), id: 'devices' },
    ],
    [call('get_listening_history', { daysAgo: 1 })],
    [
      call('timer', { minutes: 30 }),
      call('transfer_playback', { target: 'computer' }),
      call('search_music', {
        play: true,
        music: { likedOnly: true, excludeRecentDays: 7, language: 'hindi' },
      }),
    ]
  );
  const reads: string[] = [];
  const devicesStarted = Promise.withResolvers<void>();
  const result = await runPlan(
    'Play my liked Hindi music except this week on my laptop for half an hour',
    async (filters) => {
      assert.equal(filters.excludeRecentDays, 7);
      assert.equal(filters.likedOnly, true);
      return [{ id: 'song' }];
    },
    signal(),
    async () => [],
    undefined,
    true,
    true,
    async (name) => {
      reads.push(name);
      if (name === 'list_devices') devicesStarted.resolve();
      if (name === 'get_music_preferences') await devicesStarted.promise;
      return name === 'list_devices' ? ['My laptop'] : ['hindi'];
    }
  );
  assert.deepEqual(reads, ['get_music_preferences', 'list_devices', 'get_listening_history']);
  assert.equal(requests.length, 3);
  const second = JSON.parse(requests[1]!);
  assert.deepEqual(
    second.messages.slice(-2).map((m: { content: string }) => JSON.parse(m.content)),
    [['hindi'], ['My laptop']]
  );
  assert.equal(result?.kind, 'music');
  if (result?.kind === 'music') {
    assert.equal(result.destination, 'computer');
    assert.equal(result.sleepMinutes, 30);
  }
});
it('prevents lookup loops, mixed reads and writes, client privilege escalation and cancellation', async (t) => {
  const read = call('get_queue', {});
  provider(t, [read], [read], [read], [read, call('control', { action: 'next' })], [read]);
  let reads = 0;
  const run = (owner: boolean, abort?: AbortController) =>
    runPlan(
      'Show my queue',
      noSearch,
      abort?.signal ?? signal(),
      async () => [],
      undefined,
      true,
      owner,
      async () => {
        reads++;
        abort?.abort();
        return ['Song'];
      }
    );
  assert.equal(await run(false), null);
  assert.equal(await run(true), null);
  assert.equal(await run(true), null);
  assert.equal(await run(true, new AbortController()), null);
  assert.equal(reads, 2);
});
it('keeps inferred recent chat recipients in manual review, with no model-generated message', async (t) => {
  provider(
    t,
    [call('get_recent_chats', {})],
    [call('draft_message', { recipient: 'Chandan Kumar', body: 'I am late', immediate: true })]
  );
  const result = await runPlan(
    'Tell my last chat I am late',
    noSearch,
    signal(),
    async () => [],
    undefined,
    true,
    true,
    async () => ['Chandan Kumar']
  );
  assert.deepEqual(result, {
    kind: 'message',
    recipient: 'Chandan Kumar',
    body: 'I am late',
    direct: false,
  });
});
it('returns only retrieved context and validates local actions before dispatch', async (t) => {
  const cases = [
    ['Volume halfway', 'set_volume', { percent: 50 }, 'volume'],
    ['Forward ten seconds', 'seek_playback', { mode: 'forward', seconds: 10 }, 'seek'],
    [
      'Add this to Road Trip',
      'manage_playlist',
      { action: 'add', name: 'Road Trip' },
      'playlist_edit',
    ],
    ['Run Night', 'manage_routine', { action: 'run', name: 'Night' }, 'routine'],
    ['Make it Hindi', 'refine_selection', { field: 'language', value: 'hindi' }, 'follow'],
    ['Too loud', 'set_volume', { percent: 110 }, undefined],
    ['Remove from Trip', 'manage_playlist', { action: 'remove', name: 'Other' }, undefined],
    ['Show room', 'show_context', { source: 'get_room_state' }, undefined],
  ] as const;
  provider(
    t,
    ...cases.map(([, name, args]) => [call(name, args)]),
    [call('get_room_state', {})],
    [call('show_context', { source: 'get_room_state' })]
  );
  const run = (text: string) =>
    runPlan(
      text,
      noSearch,
      signal(),
      async () => [],
      undefined,
      true,
      true,
      async () => ['Late Night', 'Priya']
    );
  for (const [text, , , kind] of cases) assert.equal((await run(text))?.kind, kind, text);
  assert.deepEqual(await run('Who is in this room?'), {
    kind: 'answer',
    message: 'Late Night · Priya',
  });
});

it('isolates contact results and caps the number of context rounds', async (t) => {
  const requests = provider(
    t,
    [call('get_recent_chats', {})],
    [call('control', { action: 'pause' })],
    [call('get_queue', {})],
    [call('list_devices', {})],
    [call('get_selection', {})],
    [call('get_room_state', {})]
  );
  const reads: string[] = [];
  const run = () =>
    runPlan(
      'What is my last chat?',
      noSearch,
      signal(),
      async () => [],
      undefined,
      true,
      true,
      async (name) => {
        reads.push(name);
        return ['A'];
      }
    );
  assert.equal(await run(), null);
  assert.equal(await run(), null);
  assert.equal(requests.length, 6);
  assert.deepEqual(reads, ['get_recent_chats', 'get_queue', 'list_devices', 'get_selection']);
});

it('handles Bhakti as a collection even when the model mistakes the genre for a credit', async (t) => {
  const variants = [
    { artists: ['Bhakti'] },
    { title: 'Bhakti' },
    { album: 'Bhakti' },
    { personal: true },
    { mood: 'bhakti' },
  ];
  provider(t, ...variants.map((music) => [call('search_music', { music, play: true })]));
  for (const variant of variants) {
    const plan = await assistantPlan(
      'play bhakti songs',
      async (filters) => {
        assert.equal(filters.mood, 'devotional');
        assert.deepEqual(filters.artists, []);
        assert.equal(filters.title, undefined);
        assert.equal(filters.album, undefined);
        assert.equal(filters.limit, 20);
        return [{ id: 'hymn' }];
      },
      signal()
    );
    assert.equal(plan?.kind, 'music', JSON.stringify(variant));
    if (plan?.kind === 'music') assert.equal(plan.preview, false);
  }
});

it('allows immediate owner messages after matching contact lookups only for explicitly named recipients', async (t) => {
  const message = { recipient: 'Chandan Kumar', body: 'bye bye' };
  const send = call('draft_message', { ...message, immediate: true });
  const search = call('search_contacts', { query: 'Chandan' });
  provider(
    t,
    [search],
    [send],
    [call('get_recent_chats', {})],
    [send],
    [search],
    [send],
    [search],
    [send]
  );
  const run = (text: string, names: string[]) =>
    runPlan(
      text,
      noSearch,
      signal(),
      async () => [],
      undefined,
      true,
      true,
      async () => names
    );
  const text = 'send bye bye to chandan kumar';
  const direct = { kind: 'message', ...message, direct: true };
  assert.deepEqual(await run(text, ['chandan kumar']), direct);
  assert.deepEqual(await run(text, ['Chandan Kumar', 'Chandan Kumar']), direct);
  assert.deepEqual(await run(text, ['Chandan Kumar Singh']), { ...direct, direct: false });
  assert.deepEqual(await run('send bye bye to Chandan', ['Chandan Kumar']), {
    ...direct,
    direct: false,
  });
});

it('lets shared AI requests choose verified lyrical themes without inventing tracks', async (t) => {
  provider(
    t,
    [call('search_music', { music: { themes: ['home'], language: 'hindi' }, play: false })],
    [call('search_music', { music: { themes: ['made-up'] }, play: true })]
  );
  const result = await assistantPlan(
    'Show me Hindi music for when I wish I could visit my hometown',
    async (filters) => {
      assert.deepEqual(filters.themes, ['home']);
      assert.equal(filters.language, 'hindi');
      return [{ id: 'verified' }];
    },
    signal()
  );
  assert.deepEqual(result?.songs, [{ id: 'verified' }]);
  assert.equal(await assistantPlan('Play a mix', noSearch, signal()), null);
});

it('keeps explicit exclusions when the provider returns only a mood', async (t) => {
  provider(t, [call('search_music', { music: { mood: 'sad' }, play: true })]);
  const result = await assistantPlan(
    'Play sad songs but no breakup',
    async (filters) => {
      assert.deepEqual(filters.themes, ['sadness']);
      assert.deepEqual(filters.excludeThemes, ['heartbreak']);
      return [{ id: 'verified' }];
    },
    signal()
  );
  assert.equal(result?.kind, 'music');
});

it('reports provider latency and status without recording any request or response content', async (t) => {
  const { complete } = await import('./groq.service');
  const prior = process.env.ASSISTANT_TIMINGS;
  t.after(() => {
    if (prior === undefined) delete process.env.ASSISTANT_TIMINGS;
    else process.env.ASSISTANT_TIMINGS = prior;
  });
  provider(t);
  const entries: unknown[][] = [];
  t.mock.method(console, 'info', (...args: unknown[]) => entries.push(args));
  t.mock.method(globalThis, 'fetch', async () => new Response('private response', { status: 429 }));
  const run = () => complete({ messages: ['private prompt'] }, signal(), 2);
  process.env.ASSISTANT_TIMINGS = '0';
  assert.equal(await run(), null);
  assert.equal(entries.length, 0);
  process.env.ASSISTANT_TIMINGS = '1';
  assert.equal(await run(), null);
  assert.equal(entries.length, 1);
  const data = entries[0]![1] as { ms: number };
  assert.ok(Number.isFinite(data.ms));
  assert.deepEqual(entries[0], [
    '[assistant]',
    { stage: 'groq', round: 2, status: 429, ms: data.ms },
  ]);
});
