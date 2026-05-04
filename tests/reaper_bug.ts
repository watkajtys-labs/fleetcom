import { useTrackStore } from '../src/store.ts';
import { Track } from '../src/types.ts';

const store = useTrackStore.getState();
store.setTracks(() => {
  return [
    { id: 'track1', x: 0, y: 0, spd: 3600 } as unknown as Track,
  ];
}, 1000); 

store.applyTrackDeltas([
  { id: 'track1', x: 0, y: 0, spd: 3600, interceptors: [] } as unknown as Track
], [], 1500); 

console.log("Last sweep time after reaper:", useTrackStore.getState().lastSweepTime);
