import { WebGLEngine } from './Engine';
import { Track } from '../types';

const FRIEND_SHAPE: number[] = [];
for (let i = 0; i <= 16; i++) {
  const theta = Math.PI - (i / 16) * Math.PI; // from PI to 0
  FRIEND_SHAPE.push(12 + Math.cos(theta) * 8, 14 - Math.sin(theta) * 8);
}
FRIEND_SHAPE.push(4, 14); // close the base

const NTDS_SHAPES: Record<string, number[]> = {
  // We represent shapes as a list of coordinates [x, y, x, y, ...]
  // 12 is the center. So 4 is -8, 20 is +8. 14 is +2, 4 is -8.
  FRIEND: FRIEND_SHAPE,
  ASSUMED_FRIEND: FRIEND_SHAPE,
  HOSTILE: [4, 14, 12, 4, 20, 14, 4, 14], // diamond/triangle
  NEUTRAL: [4, 14, 4, 4, 20, 4, 20, 14, 4, 14], // square
  UNKNOWN: [4, 14, 4, 8, 8, 4, 16, 4, 20, 8, 20, 14, 4, 14], // clover
  PENDING: [4, 14, 4, 8, 8, 4, 16, 4, 20, 8, 20, 14, 4, 14],
  SUSPECT: [4, 14, 4, 8, 8, 4, 16, 4, 20, 8, 20, 14, 4, 14]
};

export class TacticalRenderer {
  engine: WebGLEngine;
  
  constructor(canvas: HTMLCanvasElement) {
    this.engine = new WebGLEngine(canvas);
  }

  render(
    tracks: Record<string, Track>, 
    camera: { x: number, y: number, zoom: number },
    width: number, 
    height: number,
    hookedTrackIds: string[],
    filters: any,
    lastSweepTime: number,
    now: number,
    defendedAssets: Record<string, any>,
    batteryPos: { x: number, y: number },
    bullseyePos: { x: number, y: number }
  ) {
    this.engine.setCamera(camera.x, camera.y, camera.zoom, width, height);
    this.engine.beginFrame();

    // 1. Draw Map Background Elements
    this.drawMap(camera.zoom, batteryPos, bullseyePos, defendedAssets);

    // 2. Draw Entities
    const currentSimTime = now;
    const elapsedSinceLastSweep = (now - lastSweepTime) / 1000;

    for (const trackId in tracks) {
      const track = tracks[trackId];
      if (!track || track.detected === false) continue;

      const isHooked = hookedTrackIds.includes(trackId);

      const isVisible = (
        (filters.showUnknowns || (track.type !== 'UNKNOWN' && track.type !== 'PENDING')) &&
        (filters.showFriends || track.type !== 'FRIEND') &&
        (filters.showNeutrals || (track.type !== 'NEUTRAL' && track.type !== 'ASSUMED_FRIEND')) &&
        (filters.showHostiles || (track.type !== 'HOSTILE' && track.type !== 'SUSPECT'))
      );

      if (!isVisible && !isHooked) continue;

      // Calculate smoothed position
      const rad = track.hdg * (Math.PI / 180);
      const spdNmSec = track.spd / 3600;
      const smoothX = track.x + Math.sin(rad) * (spdNmSec * elapsedSinceLastSweep);
      const smoothY = track.y - Math.cos(rad) * (spdNmSec * elapsedSinceLastSweep);

      // Color mapping
      let r = 1, g = 1, b = 0; // Yellow
      if (track.type === 'FRIEND') { r = 0; g = 1; b = 0.2; } // Tactical Green (#00FF33)
      else if (track.type === 'ASSUMED_FRIEND' || track.type === 'NEUTRAL') { r = 0; g = 1; b = 1; } // Cyan
      else if (track.type === 'HOSTILE') { r = 1; g = 0; b = 0; } // Red
      else if (track.type === 'SUSPECT') { r = 1; g = 0.53; b = 0; } // Orange

      // Track History Breadcrumbs
      if (track.history && track.history.length > 0) {
        for (let i = 0; i < track.history.length; i++) {
            const pos = track.history[i];
            const alpha = 0.45 * Math.pow(1 - i / track.history.length, 1.2);
            // using radius 0.1/zoom -> diameter 0.2/zoom
            // points size is in pixels. zoom is pixels per NM. So size = 0.2.
            this.engine.addPoint(pos.x, pos.y, r, g, b, alpha, 0.2);
        }
      }

      // Pairing Lines & Missiles
      if (track.interceptors) {
        for (const interceptor of track.interceptors) {
          const age = now - interceptor.engagementTime;
          const progress = Math.min(1, Math.max(0, age / interceptor.interceptDuration));
          
          if (progress < 1 && (isHooked || age <= 1500)) {
             // draw pairing line
             const remainingTimeSecs = Math.max(0, (interceptor.interceptDuration - age) / 1000);
             const totalTimeFromLastSweep = elapsedSinceLastSweep + remainingTimeSecs;
             const expectedInterceptX = track.x + Math.sin(rad) * (spdNmSec * totalTimeFromLastSweep);
             const expectedInterceptY = track.y - Math.cos(rad) * (spdNmSec * totalTimeFromLastSweep);

             const visualProgress = Math.pow(progress, 0.8);
             let currentMissileX = interceptor.launchPos.x + (expectedInterceptX - interceptor.launchPos.x) * visualProgress;
             let currentMissileY = interceptor.launchPos.y + (expectedInterceptY - interceptor.launchPos.y) * visualProgress;

             if (interceptor.isPkHit === false && progress > 0.85) {
                const missProgress = (progress - 0.85) / 0.15;
                const driftX = Math.sin(interceptor.engagementTime) * 2.5 * missProgress;
                const driftY = Math.cos(interceptor.engagementTime) * 2.5 * missProgress;
                currentMissileX += driftX;
                currentMissileY += driftY;
             }

             // dashed cyan pairing line: #00E5FF -> 0, 0.9, 1.0
             this.engine.addLine(interceptor.launchPos.x, interceptor.launchPos.y, currentMissileX, currentMissileY, 0, 0.9, 1.0, 0.6, 0.4 / camera.zoom, 1.0 / camera.zoom);
             
             // Speed leader of missile
             const dx = expectedInterceptX - currentMissileX;
             const dy = expectedInterceptY - currentMissileY;
             const dirDist = Math.sqrt(dx * dx + dy * dy);
             const missileSpeedScale = 0.5;
             const leadX = dirDist > 0 ? currentMissileX + (dx / dirDist) * missileSpeedScale : currentMissileX;
             const leadY = dirDist > 0 ? currentMissileY + (dy / dirDist) * missileSpeedScale : currentMissileY;
             this.engine.addLine(currentMissileX, currentMissileY, leadX, leadY, 0, 0.9, 1.0, 0.6);
             
             // Head chevron of missile... approximated as a small solid triangle or points
             this.engine.addPoint(currentMissileX, currentMissileY, 0, 0.9, 1.0, 1.0, 0.6);
          }
        }
      }

      // Draw NTDS Shape
      const scale = 0.06 / camera.zoom;
      const pts = NTDS_SHAPES[track.type] || NTDS_SHAPES.UNKNOWN;
      
      const dashOn = track.coasting ? 4 * scale : 0;
      const dashTotal = track.coasting ? 8 * scale : 0;
      
      let worldPts = [];
      for(let i=0; i<pts.length; i+=2) {
         worldPts.push({
           x: smoothX + (pts[i] - 12) * scale,
           y: smoothY + (pts[i+1] - 12) * scale
         });
      }
      this.engine.addLineString(worldPts, r, g, b, 1.0, dashOn, dashTotal);

      // Draw modifier for missile (inner chevron)
      if (track.category === 'TBM' || track.category === 'CM' || track.category === 'ROCKET') {
        const modPts = [6, 15, 12, 7, 18, 15, 12, 12, 6, 15];
        let mPts = [];
        for(let i=0; i<modPts.length; i+=2) {
          mPts.push({ x: smoothX + (modPts[i] - 12) * scale, y: smoothY + (modPts[i+1] - 12) * scale });
        }
        this.engine.addLineString(mPts, r, g, b, 1.0, dashOn, dashTotal);
      }

      // Vector Line
      const vectorLength = Math.min(4.0, (track.spd / 3600) * 10);
      const vecDx = Math.sin(rad);
      const vecDy = -Math.cos(rad);
      const vecDashOn = track.coasting ? 0.5 / camera.zoom : 0;
      const vecDashTot = track.coasting ? 1.0 / camera.zoom : 0;
      
      this.engine.addLine(
         smoothX + vecDx * (0.8 / camera.zoom), 
         smoothY + vecDy * (0.8 / camera.zoom), 
         smoothX + vecDx * (vectorLength + (0.8 / camera.zoom)), 
         smoothY + vecDy * (vectorLength + (0.8 / camera.zoom)), 
         r, g, b, 0.4, vecDashOn, vecDashTot
      );

      // Hook box
      if (isHooked) {
        const hs = 0.9 / camera.zoom;
        const box = [
          {x: smoothX - hs, y: smoothY - hs},
          {x: smoothX + hs, y: smoothY - hs},
          {x: smoothX + hs, y: smoothY + hs},
          {x: smoothX - hs, y: smoothY + hs},
          {x: smoothX - hs, y: smoothY - hs}
        ];
        this.engine.addLineString(box, 0, 1, 1, 0.6); // Cyan box
        
        // Leader line to text
        this.engine.addLine(smoothX + 0.8/camera.zoom, smoothY + 0.8/camera.zoom, smoothX + 1.8/camera.zoom, smoothY + 1.8/camera.zoom, r, g, b, 0.5);
      }
    }

    this.engine.flush();
  }

  drawMap(zoom: number, batteryPos: {x:number, y:number}, bullseyePos: {x:number, y:number}, assets: Record<string, any>) {
     // Regions...
     // Just doing a few basic lines for the map for now.
     // Borders: #666666 -> 0.4, 0.4, 0.4
     this.engine.addLine(82, -12, 108, 8, 0.4, 0.4, 0.4, 0.8, 3/zoom, 6/zoom);
     this.engine.addLineString([{x:125,y:120}, {x:95,y:140}, {x:40,y:210}], 0.4, 0.4, 0.4, 0.8, 3/zoom, 6/zoom);
     
     // UAE
     const uaePts = [
       {x:-150, y:250}, {x:-50, y:150}, {x:20, y:80}, {x:35, y:65}, 
       {x:32, y:62}, {x:35, y:60}, {x:38, y:62}, {x:40, y:60},
       {x:45, y:55}, {x:43, y:52}, {x:45, y:50}, {x:47, y:52}, {x:48, y:53},
       {x:52, y:49}, {x:58, y:43}, {x:56, y:40}, {x:58, y:39}, {x:60, y:42},
       {x:68, y:34}, {x:75, y:15}, {x:80, y:-10}, {x:85, y:-40}, {x:90, y:-50},
       {x:110, y:10}, {x:120, y:40}, {x:128, y:100}, {x:145, y:250}
     ];
     this.engine.addLineString(uaePts, 0.4, 0.4, 0.4, 0.6);

     // Iran
     const iranPts = [
        {x:-150, y:-20}, {x:-50, y:-60}, {x:0, y:-70}, {x:50, y:-80}, {x:80, y:-110}, {x:150, y:-130}
     ];
     this.engine.addLineString(iranPts, 0.4, 0.4, 0.4, 0.4);

     // World Islands
     this.engine.addLineString([{x:51, y:46}, {x:53, y:44}, {x:55, y:46}, {x:53, y:48}, {x:51, y:46}], 0.4, 0.4, 0.4, 0.5);

     // Range rings around battery
     this.engine.addCircleLines(batteryPos.x, batteryPos.y, 10, 0, 0.17, 0.25, 0.4);
     this.engine.addCircleLines(batteryPos.x, batteryPos.y, 20, 0, 0.17, 0.25, 0.4);
     this.engine.addCircleLines(batteryPos.x, batteryPos.y, 50, 0, 0.17, 0.25, 0.4);
     this.engine.addCircleLines(batteryPos.x, batteryPos.y, 100, 0, 0.17, 0.25, 0.4, 64, 0.5/zoom, 1.0/zoom);

     // WEZ
     this.engine.addCircleLines(batteryPos.x, batteryPos.y, 35, 1, 0, 0, 0.5, 64, 0.2/zoom, 0.4/zoom);
     this.engine.addCircleLines(batteryPos.x, batteryPos.y, 40, 1, 1, 0, 0.5, 64, 0.5/zoom, 1.0/zoom);
     this.engine.addCircleLines(batteryPos.x, batteryPos.y, 100, 1, 0, 1, 0.5, 64, 1.0/zoom, 2.0/zoom);

     // Radar FOV
     this.engine.addLine(batteryPos.x, batteryPos.y, batteryPos.x - 43.3, batteryPos.y - 75, 0, 1, 1, 0.3, 1/zoom, 3/zoom);
     this.engine.addLine(batteryPos.x, batteryPos.y, batteryPos.x + 43.3, batteryPos.y - 75, 0, 1, 1, 0.3, 1/zoom, 3/zoom);
     this.engine.addLine(batteryPos.x, batteryPos.y, batteryPos.x, batteryPos.y - 86.6, 0, 1, 1, 0.3, 2/zoom, 4/zoom);

     // Battery pos
     this.engine.addLineString([
         {x:batteryPos.x - 0.5/zoom, y:batteryPos.y - 0.5/zoom},
         {x:batteryPos.x + 0.5/zoom, y:batteryPos.y - 0.5/zoom},
         {x:batteryPos.x + 0.5/zoom, y:batteryPos.y + 0.5/zoom},
         {x:batteryPos.x - 0.5/zoom, y:batteryPos.y + 0.5/zoom},
         {x:batteryPos.x - 0.5/zoom, y:batteryPos.y - 0.5/zoom}
     ], 0, 1, 1, 1.0);

     // Bullseye
     this.engine.addCircleLines(bullseyePos.x, bullseyePos.y, 1.5, 0, 1, 1, 1.0);
     this.engine.addPoint(bullseyePos.x, bullseyePos.y, 0, 1, 1, 1.0, 0.4);
     this.engine.addLine(bullseyePos.x - 2, bullseyePos.y, bullseyePos.x + 2, bullseyePos.y, 0, 1, 1, 1.0);
     this.engine.addLine(bullseyePos.x, bullseyePos.y - 2, bullseyePos.x, bullseyePos.y + 2, 0, 1, 1, 1.0);

     // Defended Assets
     for(const key in assets) {
         const a = assets[key];
         const hs = 0.8/zoom;
         this.engine.addLineString([
             {x: a.x - hs, y: a.y - hs},
             {x: a.x + hs, y: a.y - hs},
             {x: a.x + hs, y: a.y + hs},
             {x: a.x - hs, y: a.y + hs},
             {x: a.x - hs, y: a.y - hs}
         ], 0, 0.9, 1.0, 1.0);
         if(a.hasCram) {
             this.engine.addCircleLines(a.x, a.y, 2.5, 0, 0.9, 1.0, 0.5, 32, 0.2/zoom, 0.4/zoom);
         }
     }
  }
}
