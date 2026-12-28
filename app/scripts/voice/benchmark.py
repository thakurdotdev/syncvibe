"""Summarize assistant timing events from adb logcat without saving logs or speech."""
import json
import math
import sys

turns = {}
stages = ['microphone ready', 'first partial', 'end of speech', 'final result', 'request complete']
for line in sys.stdin:
    _, marker, payload = line.partition('[assistant] ')
    if not marker:
        continue
    try:
        event, _ = json.JSONDecoder().raw_decode(payload)
        turn, stage, ms = event['turn'], event['stage'], event['ms']
        if isinstance(turn, str) and stage in stages and isinstance(ms, int) and ms >= 0:
            turns.setdefault(turn, {})[stage] = ms
    except (ValueError, TypeError, KeyError):
        continue

def report(label, times):
    times.sort()
    if times:
        print(label, 'samples', len(times), 'p50', times[math.ceil(.5*len(times))-1],
              'p95', times[math.ceil(.95*len(times))-1], 'ms')

print('Turns', len(turns))
for stage in stages:
    report(stage, [t[stage] for t in turns.values() if stage in t])
for start, end in zip(stages[2:], stages[3:]):
    report(start + ' to ' + end, [t[end] - t[start] for t in turns.values()
                                 if start in t and end in t and t[end] >= t[start]])
