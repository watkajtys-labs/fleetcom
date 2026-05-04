import { useTrackStore } from '../src/store.ts';
import { Track } from '../src/types.ts';

const store = useTrackStore.getState();

store.setTracks(() => {
  return [
    { id: 'track1', x: 0, y: 0 } as unknown as Track,
    { id: 'track2', x: 0, y: 0 } as unknown as Track,
  ];
}, 100);

console.log("Track 1 exists:", !!useTrackStore.getState().tracks['track1']);

store.applyTrackDeltas([
  { id: 'track1', x: 1, y: 1 } as unknown as Track
], ['track2'], 103);

const s2 = useTrackStore.getState();
console.log("Track 1 x:", s2.tracks['track1']?.x);
console.log("Track 2 exists:", !!s2.tracks['track2']);
console.log("Track IDs:", s2.trackIds);
