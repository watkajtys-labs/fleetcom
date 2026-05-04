import { Track, EngagementDoctrine, DefendedAsset } from './types';
import { BATTERY_POS, WEAPON_STATS, DEFENDED_ASSETS } from './constants';
import { getThreatName, calculateRangeSq, calculateBearing, calculateTrueTimeOfFlight, MACH_TO_NM_SEC } from './utils';
import { processFighters, AIEvent } from './ai';

let tracks: Record<string, Track> = {};
let wcs: 'TIGHT' | 'FREE' = 'TIGHT';
let doctrine: EngagementDoctrine = { thaad: 0, pac3: 0, tamir: 0, cram: 1 };
let inventory = { pac3: 32, tamir: 120, thaad: 8, cram: 999 };
let assets: Record<string, DefendedAsset> = {};
let lastSweepTime: number = Date.now();
let now: number = Date.now();
let isPaused: boolean = false;
let isStarted: boolean = false;
let simTimeSecs = 0;

let sweepTimer: any = null;
let reaperTimer: any = null;

const clone = <T>(obj: T): T => JSON.parse(JSON.stringify(obj));

let lastRealTime = Date.now();
let timeTimer: any = null;

self.onmessage = (e) => {
  const msg = e.data;
  switch (msg.type) {
    case 'INIT':
      const newTracksMap: Record<string, Track> = {};
      msg.tracks.forEach((t: Track) => {
        newTracksMap[t.id] = t;
      });
      tracks = newTracksMap;
      wcs = msg.wcs;
      doctrine = msg.doctrine;
      inventory = msg.inventory;
      assets = {};
      DEFENDED_ASSETS.forEach(a => assets[a.id] = { ...a });
      now = msg.now;
      lastRealTime = Date.now();
      lastSweepTime = msg.now;
      isStarted = true;
      startTimers();
      break;

    case 'UPDATE_WCS':
      wcs = msg.wcs;
      break;

    case 'UPDATE_DOCTRINE':
      doctrine = msg.doctrine;
      break;

    case 'UPDATE_INVENTORY':
      inventory = msg.inventory;
      break;

    case 'SET_PAUSED':
      isPaused = msg.isPaused;
      if (!isPaused) {
        now = msg.now;
        lastRealTime = Date.now();
      }
      break;

    case 'UPDATE_TIME':
      if (!isPaused) {
        now = msg.now;
        lastRealTime = Date.now();
      }
      break;
      
    case 'ADD_TRACKS':
      msg.tracks.forEach((t: Track) => {
        tracks[t.id] = t;
      });
      break;

    case 'UPDATE_TRACK':
      if (tracks[msg.id]) {
        tracks[msg.id] = { ...tracks[msg.id], ...msg.updater };
      }
      break;

    case 'REMOVE_TRACKS':
      msg.ids.forEach((id: string) => {
        delete tracks[id];
      });
      break;
  }
};

function startTimers() {
  if (sweepTimer) clearInterval(sweepTimer);
  if (reaperTimer) clearInterval(reaperTimer);
  if (timeTimer) clearInterval(timeTimer);

  sweepTimer = setInterval(runSweep, 3000);
  reaperTimer = setInterval(runReaper, 100);
  timeTimer = setInterval(() => {
    const currentReal = Date.now();
    const dt = currentReal - lastRealTime;
    lastRealTime = currentReal;
    if (!isPaused && isStarted) {
      now += dt;
    }
  }, 50);
}

function tracksEqual(a: Track, b: Track): boolean {
  if (a.x !== b.x || a.y !== b.y) return false;
  if (a.spd !== b.spd || a.alt !== b.alt || a.hdg !== b.hdg || a.fuel !== b.fuel) return false;
  if (a.type !== b.type || a.threatName !== b.threatName || a.detected !== b.detected) return false;
  if (a.isRTB !== b.isRTB || a.isInterrogating !== b.isInterrogating || a.iffInterrogated !== b.iffInterrogated) return false;
  
  if ((a.interceptors?.length || 0) !== (b.interceptors?.length || 0)) return false;
  if (a.interceptors && b.interceptors && a.interceptors.length > 0) {
    for (let i = 0; i < a.interceptors.length; i++) {
      const ai = a.interceptors[i];
      const bi = b.interceptors[i];
      if (ai.id !== bi.id || ai.interceptTtl !== bi.interceptTtl || ai.isPkHit !== bi.isPkHit) return false;
    }
  }
  
  if (a.targetWaypoint?.x !== b.targetWaypoint?.x || a.targetWaypoint?.y !== b.targetWaypoint?.y) return false;
  if (a.patrolWaypoint?.x !== b.patrolWaypoint?.x || a.patrolWaypoint?.y !== b.patrolWaypoint?.y) return false;
  return true;
}

// We will inline the body of sweepTimer and reaperTimer, replacing React state refs with local variables
function runSweep() {
  if (isPaused || !isStarted) return;
  simTimeSecs += 3; // roughly 3 seconds
  const sweepSimTime = now;
  
  const events: any[] = [];
  const actualElapsedSecs = Math.max(0.1, Math.min((sweepSimTime - lastSweepTime) / 1000, 5.0));
  
  let currentTracks = Object.values(tracks);
  
  // 1 & 2 & 3. Progress intercepts, Standard movement, and ROE Processor
  let nextTracks = currentTracks.map(track => {
    // 1. Progress intercepts
    let newInterceptors = track.interceptors;
    if (newInterceptors && newInterceptors.length > 0) {
      newInterceptors = newInterceptors.map(i => ({
        ...i,
        interceptTtl: Math.max(0, i.interceptTtl - actualElapsedSecs)
      })); 
    }

    // 2. Movement
    const initialSpeedFactor = (track.spd / 3600) * actualElapsedSecs;
    const radOld = track.hdg * (Math.PI / 180);
    let resX = track.x + Math.sin(radOld) * initialSpeedFactor;
    let resY = track.y - Math.cos(radOld) * initialSpeedFactor;

    let newSpd = track.spd;
    let newAlt = track.alt;
    let newHdg = track.hdg;
    let newTargetWaypoint = track.targetWaypoint;
    let newFuel = track.fuel;

    if (track.isFighter) {
      let targetSpd = 500;
      if (track.isRTB) targetSpd = 600;
      else if (newTargetWaypoint) targetSpd = 1300;

      const accelRate = 50 * actualElapsedSecs;
      const decelRate = 30 * actualElapsedSecs;
      if (newSpd < targetSpd) newSpd = Math.min(targetSpd, newSpd + accelRate);
      else if (newSpd > targetSpd) newSpd = Math.max(targetSpd, newSpd - decelRate);

      if (track.alt < 50000) newAlt = Math.min(50000, track.alt + (500 * actualElapsedSecs));

      if (newFuel !== undefined) {
        const burnRatePerSec = newSpd > 600 ? 50 : 13;
        newFuel = Math.max(0, newFuel - (burnRatePerSec * actualElapsedSecs));
      }

      if (newTargetWaypoint) {
        const dx = newTargetWaypoint.x - track.x;
        const dy = newTargetWaypoint.y - track.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        
        if (dist > 1.5) {
          let desiredHdg = Math.atan2(dx, -dy) * (180 / Math.PI);
          if (desiredHdg < 0) desiredHdg += 360;
          let hdgDiff = desiredHdg - newHdg;
          if (hdgDiff > 180) hdgDiff -= 360;
          if (hdgDiff < -180) hdgDiff += 360;
          const turnRate = Math.max(-10 * actualElapsedSecs, Math.min(10 * actualElapsedSecs, hdgDiff));
          newHdg = (newHdg + turnRate + 360) % 360;
        } else {
          if (!track.isRTB) {
            if (newTargetWaypoint !== null) {
              events.push({ type: 'LOG', message: `${track.id}: On station.`, logType: 'INFO' });
            }
            newTargetWaypoint = undefined;
            newHdg = (newHdg + (3 * actualElapsedSecs)) % 360;
          }
        }
      } else {
        newHdg = (newHdg + (3 * actualElapsedSecs)) % 360;
      }
    } else {
      const distToBattery = calculateRangeSq(track.x, track.y, BATTERY_POS.x, BATTERY_POS.y, track.alt, 0);
      
      if (track.id === 'FLT-EK404' || (track.category === 'FW' && track.targetWaypoint && !track.isFighter)) {
        if (track.id !== 'FLT-EK404' || simTimeSecs >= 25) {
          const targetX = track.targetWaypoint ? track.targetWaypoint.x : 60;
          const targetY = track.targetWaypoint ? track.targetWaypoint.y : 46;
          const dx = targetX - track.x;
          const dy = targetY - track.y;
          const distToTarget = Math.sqrt(dx * dx + dy * dy);
          
          if (distToTarget > 2) {
            let desiredHdg = Math.atan2(dx, -dy) * (180 / Math.PI);
            if (desiredHdg < 0) desiredHdg += 360;
            let hdgDiff = desiredHdg - newHdg;
            if (hdgDiff > 180) hdgDiff -= 360;
            if (hdgDiff < -180) hdgDiff += 360;
            
            if (track.id === 'FLT-EK404' && Math.abs(hdgDiff) > 170 && hdgDiff < 0) hdgDiff = -hdgDiff;
            
            newHdg = (newHdg + Math.max(-4 * actualElapsedSecs, Math.min(4 * actualElapsedSecs, hdgDiff)) + 360) % 360;

            if (newAlt > 5000) newAlt = Math.max(5000, newAlt - 166 * actualElapsedSecs); 
            if (track.id === 'FLT-EK404' && newSpd < 650) newSpd += 10 * actualElapsedSecs; 
          } else if (distToTarget > 0.5) {
            newAlt = Math.max(1000, newAlt - 500 * actualElapsedSecs);
            if (newSpd > 250) newSpd -= 50 * actualElapsedSecs;
          } else {
            newAlt = Math.max(0, newAlt - 500 * actualElapsedSecs);
            if (newSpd > 150) newSpd -= 50 * actualElapsedSecs;
            if (newAlt === 0 && newSpd <= 150) newSpd = 0;
          }
        }
      } else if (track.category === 'TBM') {
        const tgtX = track.targetWaypoint ? track.targetWaypoint.x : BATTERY_POS.x;
        const tgtY = track.targetWaypoint ? track.targetWaypoint.y : BATTERY_POS.y;
        const distToTarget2D = calculateRangeSq(track.x, track.y, tgtX, tgtY, 0, 0);
        if (distToTarget2D < 45) {
          newAlt = Math.max(0, (distToTarget2D / 45) * 150000); 
          if (newSpd < 6000) newSpd += 400 * (actualElapsedSecs / 3.0);
        } else {
          newAlt = Math.max(150000, newAlt - 100 * (actualElapsedSecs / 3.0)); 
        }
      } else if (track.category === 'CM') {
        newAlt = Math.max(50, 100 + (Math.random() * 40 - 20)); 
      } else if (track.category === 'ROCKET') {
        const tgtX = track.targetWaypoint ? track.targetWaypoint.x : BATTERY_POS.x;
        const tgtY = track.targetWaypoint ? track.targetWaypoint.y : BATTERY_POS.y;
        const distToTarget2D = calculateRangeSq(track.x, track.y, tgtX, tgtY, 0, 0);
        const apogee = 30000;
        if (distToTarget2D > 45) {
           newAlt = apogee;
        } else {
           newAlt = Math.max(0, distToTarget2D * (apogee / 45));
        }
      } else if (track.category === 'UAS') {
        newAlt = Math.max(100, track.alt + (Math.random() * 20 - 10));
        if (track.targetWaypoint) {
          const desiredHdg = calculateBearing(track.x, track.y, track.targetWaypoint.x, track.targetWaypoint.y);
          let hdgDiff = desiredHdg - newHdg;
          if (hdgDiff > 180) hdgDiff -= 360;
          if (hdgDiff < -180) hdgDiff += 360;
          newHdg = (newHdg + Math.max(-2, Math.min(2, hdgDiff)) * (actualElapsedSecs / 3.0) + 360) % 360;
        }
      }

      if (track.targetHdg !== undefined) {
        let hdgDiff = track.targetHdg - newHdg;
        if (hdgDiff > 180) hdgDiff -= 360;
        if (hdgDiff < -180) hdgDiff += 360;
        newHdg = (newHdg + Math.max(-3 * actualElapsedSecs, Math.min(3 * actualElapsedSecs, hdgDiff)) + 360) % 360;
      }
      if (track.targetSpd !== undefined) {
        const spdDiff = track.targetSpd - newSpd;
        newSpd = newSpd + Math.max(-10 * actualElapsedSecs, Math.min(10 * actualElapsedSecs, spdDiff));
      }
      if (track.category === 'CM' && track.targetWaypoint) {
        const desiredHdg = calculateBearing(track.x, track.y, track.targetWaypoint.x, track.targetWaypoint.y);
        let hdgDiff = desiredHdg - newHdg;
        if (hdgDiff > 180) hdgDiff -= 360;
        if (hdgDiff < -180) hdgDiff += 360;
        newHdg = (newHdg + Math.max(-10, Math.min(10, hdgDiff)) * (actualElapsedSecs / 3.0) + 360) % 360;
      }
    }

    const moveFactor = (newSpd / 3600) * actualElapsedSecs;
    if (track.category === 'TBM' || track.category === 'ROCKET' || track.category === 'CM' || track.category === 'UAS') {
      const tgtX = track.targetWaypoint ? track.targetWaypoint.x : BATTERY_POS.x;
      const tgtY = track.targetWaypoint ? track.targetWaypoint.y : BATTERY_POS.y;
      const distToWaypoint = calculateRangeSq(track.x, track.y, tgtX, tgtY, 0, 0); 
      if (distToWaypoint <= moveFactor) {
        resX = tgtX;
        resY = tgtY;
        newSpd = 0; 
        newAlt = 0; 
      }
    }

    const isStealthy = track.category === 'UAS' || track.alt < 500;
    const rangeToBattery = calculateRangeSq(resX, resY, BATTERY_POS.x, BATTERY_POS.y, newAlt, 0);
    const radarHorizonNm = 1.23 * (Math.sqrt(100) + Math.sqrt(newAlt));
    let detectionRange = radarHorizonNm;
    if (isStealthy) detectionRange *= 0.45; 

    const isDetectedByBattery = rangeToBattery <= detectionRange;
    let spottedByFighter = false;
    
    if (!isDetectedByBattery && track.sensor !== 'L16') {
      for (const f of currentTracks) {
        if (f.isFighter && !f.isRTB) {
          const distToFighter = calculateRangeSq(resX, resY, f.x, f.y, newAlt, f.alt);
          const fighterDetectRangeSq = isStealthy ? 400 : 1600;
          if (distToFighter <= fighterDetectRangeSq) {
            spottedByFighter = true;
            break;
          }
        }
      }
    }

    const isDetected = track.sensor === 'L16' || isDetectedByBattery || spottedByFighter;
    const newHistory = [{x: track.x, y: track.y}, ...track.history].slice(0, 15);
    
    let updatedTrack = { ...track, x: resX, y: resY, history: newHistory, coasting: track.tq <= 2, detected: isDetected, spd: newSpd, alt: newAlt, hdg: newHdg, targetWaypoint: newTargetWaypoint, fuel: newFuel, interceptors: newInterceptors };

    if (updatedTrack.id === 'FLT-EK404' && simTimeSecs >= 10 && updatedTrack.type !== 'SUSPECT' && updatedTrack.type !== 'HOSTILE') {
       updatedTrack.type = 'SUSPECT';
       updatedTrack.threatName = 'HIJACK';
    }

    if (updatedTrack.type === 'PENDING' || updatedTrack.type === 'UNKNOWN') {
      if (updatedTrack.category === 'TBM' || updatedTrack.category === 'ROCKET' || updatedTrack.category === 'CM') {
         updatedTrack.type = 'HOSTILE';
         updatedTrack.threatName = getThreatName(updatedTrack.category);
      } else if (updatedTrack.category === 'UAS') {
        updatedTrack.type = 'SUSPECT';
        updatedTrack.threatName = 'UAS';
      }
    }
    if (updatedTrack.type === 'SUSPECT' && updatedTrack.category === 'UAS') {
       for (const asset of DEFENDED_ASSETS) {
         if (calculateRangeSq(updatedTrack.x, updatedTrack.y, asset.x, asset.y) < 225) { 
           updatedTrack.type = 'HOSTILE';
           break;
         }
       }
    }
    return updatedTrack;
  });

  // 4. Fighter AI
  nextTracks = processFighters(nextTracks as Track[], events as AIEvent[], sweepSimTime) as any;

  // 5, 6, 7. Auto-Engagement
  let shotsFiredThisSweep = 0;
  let inventoryChanged = false;

  nextTracks = nextTracks.map(t => {
    let updatedTrack = { ...t };
    let changed = false;

    if (updatedTrack.isFighter && !updatedTrack.isRTB) {
      if (updatedTrack.missilesRemaining === 0) {
        events.push({ type: 'LOG', message: `${updatedTrack.id}: Winchester. RTB Al Minhad.`, logType: 'INFO' });
        updatedTrack.isRTB = true;
        updatedTrack.targetWaypoint = { x: 57.5, y: 62.5 };
        changed = true;
      } else if (updatedTrack.fuel !== undefined && updatedTrack.maxFuel !== undefined && updatedTrack.fuel < (updatedTrack.maxFuel * 0.25)) {
        events.push({ type: 'LOG', message: `${updatedTrack.id}: Bingo fuel. RTB Al Minhad.`, logType: 'INFO' });
        updatedTrack.isRTB = true;
        updatedTrack.targetWaypoint = { x: 57.5, y: 62.5 };
        changed = true;
      }
    }

    const isHostile = updatedTrack.type === 'HOSTILE';
    const isSuspect = updatedTrack.type === 'SUSPECT';
    const isEngageable = isHostile || (wcs === 'FREE' && isSuspect);
    
    if (isEngageable) {
      const existingInterceptors = updatedTrack.interceptors ? updatedTrack.interceptors.filter(i => i.shooterId === 'BATTERY').length : 0;
      let weaponToUse: 'THAAD' | 'PAC-3' | 'TAMIR' | null = null;
      let maxSalvo = 1;

      if (updatedTrack.category === 'TBM') {
        const rngSq = calculateRangeSq(updatedTrack.x, updatedTrack.y, BATTERY_POS.x, BATTERY_POS.y, updatedTrack.alt, 0);
        if (rngSq > 1600 && rngSq <= 10000 && inventory.thaad > 0 && doctrine.thaad > 0) { weaponToUse = 'THAAD'; maxSalvo = doctrine.thaad; }
        else if (rngSq <= 1600 && inventory.pac3 > 0 && doctrine.pac3 > 0) { weaponToUse = 'PAC-3'; maxSalvo = doctrine.pac3; }
      } else if (updatedTrack.category === 'CM') {
        const rngSq = calculateRangeSq(updatedTrack.x, updatedTrack.y, BATTERY_POS.x, BATTERY_POS.y, updatedTrack.alt, 0);
        if (rngSq <= 1600 && inventory.pac3 > 0 && doctrine.pac3 > 0) { weaponToUse = 'PAC-3'; maxSalvo = doctrine.pac3; }
        else if (rngSq <= 1225 && inventory.tamir > 0 && doctrine.tamir > 0) { weaponToUse = 'TAMIR'; maxSalvo = doctrine.tamir; }
      } else if (updatedTrack.category === 'ROCKET') {
        const rngSq = calculateRangeSq(updatedTrack.x, updatedTrack.y, BATTERY_POS.x, BATTERY_POS.y, updatedTrack.alt, 0);
        if (rngSq <= 1225 && inventory.tamir > 0 && doctrine.tamir > 0) { weaponToUse = 'TAMIR'; maxSalvo = doctrine.tamir; }
      } else if (updatedTrack.category === 'UAS') {
        const rngSq = calculateRangeSq(updatedTrack.x, updatedTrack.y, BATTERY_POS.x, BATTERY_POS.y, updatedTrack.alt, 0);
        if (rngSq <= 1225 && inventory.tamir > 0 && doctrine.tamir > 0) { weaponToUse = 'TAMIR'; maxSalvo = doctrine.tamir; }
      }

      if (weaponToUse && existingInterceptors < maxSalvo) {
        const stats = WEAPON_STATS[weaponToUse];
        const rngSq = calculateRangeSq(updatedTrack.x, updatedTrack.y, BATTERY_POS.x, BATTERY_POS.y, updatedTrack.alt, 0);

        if (rngSq <= stats.range * stats.range) {
          const shotsToFire = maxSalvo - existingInterceptors;
          for (let i = 0; i < shotsToFire; i++) {
            const missileSpdNmSec = stats.speedMach * MACH_TO_NM_SEC;
            const tof = calculateTrueTimeOfFlight(BATTERY_POS, updatedTrack as Track, missileSpdNmSec);
            const targetSalvoStaggerMs = i * 2500;
            const shotDelayMs = (shotsFiredThisSweep * 1000) + targetSalvoStaggerMs;
            shotsFiredThisSweep++;
            const interceptTimeSecs = tof + (shotDelayMs / 1000);
            const maxFlightTime = stats.range / missileSpdNmSec;
            let interceptDurationSecs = tof;
            let isPkHit = Math.random() <= stats.pk;

            if (interceptDurationSecs > maxFlightTime) {
              interceptDurationSecs = maxFlightTime;
              isPkHit = false; 
            }

            const newInterceptor = {
              id: `${weaponToUse}-AUTO-${sweepSimTime}-${Math.random()}`,
              weapon: weaponToUse, shooterId: 'BATTERY', launchPos: { x: BATTERY_POS.x, y: BATTERY_POS.y },
              engagementTime: sweepSimTime + shotDelayMs, interceptDuration: interceptDurationSecs * 1000,
              interceptTtl: Math.ceil(interceptDurationSecs), initialRange: Math.sqrt(rngSq), isPkHit
            };            
            const invKey = weaponToUse.toLowerCase().replace('-3', '3') as keyof typeof inventory;
            inventory[invKey]--;
            inventoryChanged = true;
            events.push({ type: 'INTERCEPTOR_FIRED', weapon: weaponToUse });
            if (i === 0) {
              events.push({ type: 'LOG', message: `AUTO-ENGAGE TRK ${updatedTrack.id} (${weaponToUse} x${shotsToFire})`, logType: 'ACTION' });
            }
            events.push({ type: 'COST', amount: stats.cost });
            updatedTrack.interceptors = [...(updatedTrack.interceptors || []), newInterceptor];
            changed = true;
          }
        }
      }            
      if (doctrine.cram > 0 && updatedTrack.type === 'HOSTILE' && updatedTrack.category !== 'TBM' && (!updatedTrack.interceptors || !updatedTrack.interceptors.some(i => i.shooterId.startsWith('C-RAM')))) {
        for (const assetId in assets) {
          const asset = assets[assetId];
          if (!asset.hasCram) continue;
          const rngToAssetSq = calculateRangeSq(updatedTrack.x, updatedTrack.y, asset.x, asset.y, updatedTrack.alt, 0);
          if (rngToAssetSq <= 6.25) {
            const shotDelayMs = (shotsFiredThisSweep * 250); 
            shotsFiredThisSweep++;
            events.push({ type: 'INTERCEPTOR_FIRED', weapon: 'C-RAM' });
            events.push({ type: 'LOG', message: `C-RAM (${asset.id}) ENGAGING LEAKER TRK ${updatedTrack.id}`, logType: 'ACTION' });
            events.push({ type: 'COST', amount: WEAPON_STATS['C-RAM'].cost });

            const missileSpdNmSec = WEAPON_STATS['C-RAM'].speedMach * MACH_TO_NM_SEC;
            const tof = calculateTrueTimeOfFlight({x: asset.x, y: asset.y, alt: 0}, updatedTrack as Track, missileSpdNmSec);
            const maxFlightTime = WEAPON_STATS['C-RAM'].range / missileSpdNmSec;
            let interceptDurationSecs = tof;
            let isPkHit = Math.random() <= WEAPON_STATS['C-RAM'].pk;
            if (interceptDurationSecs > maxFlightTime) { interceptDurationSecs = maxFlightTime; isPkHit = false; }
            const newInterceptor = {
              id: `CRAM-${sweepSimTime}-${Math.random()}`, weapon: 'C-RAM' as const, shooterId: `C-RAM (${asset.id})`,
              launchPos: { x: asset.x, y: asset.y }, engagementTime: sweepSimTime + shotDelayMs, interceptDuration: interceptDurationSecs * 1000,
              interceptTtl: Math.ceil(interceptDurationSecs), initialRange: Math.sqrt(rngToAssetSq), isPkHit
            };                  
            updatedTrack.interceptors = [...(updatedTrack.interceptors || []), newInterceptor];
            changed = true;
            break; 
          }
        }
      }
    }
    return changed ? updatedTrack : t;
  });

  const impactedTracks: any[] = [];
  nextTracks.forEach(t => {
    const isDestroyedThisSweep = t.interceptors && t.interceptors.some(i => i.isPkHit && sweepSimTime >= (i.engagementTime + i.interceptDuration));
    if (!isDestroyedThisSweep && (t.id === 'FLT-EK404' || t.id === 'UAE-992' || t.id === 'BAW-107') && t.alt <= 100) {
      const targetX = t.targetWaypoint ? t.targetWaypoint.x : (t.id === 'FLT-EK404' ? 60 : BATTERY_POS.x);
      const targetY = t.targetWaypoint ? t.targetWaypoint.y : (t.id === 'FLT-EK404' ? 46 : BATTERY_POS.y);
      const distToTarget = calculateRangeSq(t.x, t.y, targetX, targetY);
      if (distToTarget < 2.0) {
        impactedTracks.push({ trackId: t.id, assetId: null, damage: 0, x: t.x, y: t.y });
        events.push({ type: 'LANDED', trackId: t.id } as any);
        return;
      } else if (t.id === 'FLT-EK404') {
        impactedTracks.push({ trackId: t.id, assetId: null, damage: 100, x: t.x, y: t.y });
        events.push({ type: 'CRASH', trackId: t.id, x: t.x, y: t.y } as any);
        return;
      }
    }

    if (!isDestroyedThisSweep && (t.type === 'HOSTILE' || t.type === 'SUSPECT')) {
      let hitAsset = false;
      for (const assetId in assets) {
        const asset = assets[assetId];
        const dist = calculateRangeSq(t.x, t.y, asset.x, asset.y, t.alt, 0);
        if (dist < 2.5 && t.alt < 2000) {
          let damage = 10; 
          if (t.category === 'TBM') damage = 100;
          if (t.category === 'CM') damage = 50;
          if (t.category === 'ROCKET') damage = 20;
          impactedTracks.push({ trackId: t.id, assetId: asset.id, damage, x: t.x, y: t.y });
          events.push({ type: 'IMPACT', assetId: asset.id, damage, trackId: t.id, x: t.x, y: t.y } as any);
          hitAsset = true;
          break;
        }
      }
      if (!hitAsset) {
        const tgtX = t.targetWaypoint ? t.targetWaypoint.x : BATTERY_POS.x;
        const tgtY = t.targetWaypoint ? t.targetWaypoint.y : BATTERY_POS.y;
        const isBallisticGroundHit = (t.category === 'TBM' || t.category === 'ROCKET') && t.alt <= 100 && calculateRangeSq(t.x, t.y, tgtX, tgtY, 0, 0) < 2.0;
        const isSteeredGroundHit = (t.category === 'CM' || t.category === 'UAS') && calculateRangeSq(t.x, t.y, tgtX, tgtY) < 1.0;
        if (isBallisticGroundHit || isSteeredGroundHit) {
          let damage = 10; 
          if (t.category === 'TBM') damage = 100;
          if (t.category === 'CM') damage = 50;
          if (t.category === 'ROCKET') damage = 20;
          impactedTracks.push({ trackId: t.id, assetId: null, damage, x: t.x, y: t.y });
          const distToMetroCenter = calculateRangeSq(t.x, t.y, 51, 54);
          const isPopulated = distToMetroCenter <= 12;
          events.push({ type: 'GROUND_IMPACT', trackId: t.id, damage, x: t.x, y: t.y, isPopulated } as any);
        }
      }
    }
  });

  const impactedTrackIds = new Set(impactedTracks.map(it => it.trackId));                
  let finalTracks = nextTracks.filter(t =>
    !impactedTrackIds.has(t.id) && !(t.isFighter && t.isRTB && calculateRangeSq(t.x, t.y, 57.5, 62.5) < 2) &&
    t.x >= -100 && t.x <= 200 && t.y >= -100 && t.y <= 200
  );

  const removedTrackIds = Array.from(impactedTrackIds);
  currentTracks.forEach(t => {
    if (!finalTracks.find(ft => ft.id === t.id)) {
      if (!removedTrackIds.includes(t.id)) removedTrackIds.push(t.id);
    }
  });

  const updatedTrackDeltas: Track[] = [];

  // Update local tracks map
  tracks = {};
  finalTracks.forEach(t => {
    const original = currentTracks.find(ct => ct.id === t.id);
    if (original && tracksEqual(original, t as Track)) {
      tracks[t.id] = original;
    } else {
      tracks[t.id] = t as Track;
      updatedTrackDeltas.push(t as Track);
    }
  });
  lastSweepTime = sweepSimTime;

  self.postMessage({
    type: 'SWEEP_DELTAS',
    updatedTracks: updatedTrackDeltas,
    removedTrackIds,
    sweepSimTime,
    events,
    inventory: inventoryChanged ? inventory : undefined
  });
}
function runReaper() {
  if (isPaused || !isStarted) return;
  const elapsed = 0.1; // 100ms
  
  let anyDestroyed = false;
  let anyInterceptorsRemoved = false;
  const destroyedIds = new Set<string>();
  const events: any[] = [];
  const updatedTracksList: Track[] = [];

  let currentTracks = Object.values(tracks);
  const tracksWithInterceptors = currentTracks.filter(t => t.interceptors && t.interceptors.length > 0);
  if (tracksWithInterceptors.length === 0) return;
  
  const nextTracks = currentTracks.map(t => {
    if (!t.interceptors || t.interceptors.length === 0) return t;
    const remainingInterceptors = t.interceptors.filter(i => {
      const splashTime = i.engagementTime + i.interceptDuration;
      if (now >= splashTime) {
        if (i.isPkHit && !destroyedIds.has(t.id)) {
          destroyedIds.add(t.id);
          anyDestroyed = true;
          const isHijack = t.id === 'FLT-EK404';
          const isCivilian = !isHijack && (t.category === 'FW' || t.category === 'RW') && t.type !== 'HOSTILE' && t.spd > 250 && t.alt > 10000;
          if (isHijack || isCivilian) {
            events.push({ type: 'LOG', message: `CIVILIAN AIRLINER SHOT DOWN (${t.id}). MASS CASUALTIES.`, logType: 'ALERT' });
          }
          const rad = t.hdg * (Math.PI / 180);
          const smoothX = t.x + Math.sin(rad) * ((t.spd / 3600) * elapsed);
          const smoothY = t.y - Math.cos(rad) * ((t.spd / 3600) * elapsed);
          const weaponStats = WEAPON_STATS[i.weapon as keyof typeof WEAPON_STATS];
          const costStr = weaponStats.cost >= 1000000 ? `${(weaponStats.cost / 1000000).toFixed(1)}M` : `${Math.round(weaponStats.cost / 1000)}K`;
          events.push({ type: 'SPLASH', trackId: t.id, x: smoothX, y: smoothY });
          events.push({ type: 'LOG', message: `TRACK ${t.id} SPLASH (${i.shooterId}) [-$${costStr}].`, logType: 'INFO' });
        } else if (i.isPkHit === false) {
          events.push({ type: 'LOG', message: `${i.shooterId} MISSED TRACK ${t.id} (INTERCEPTOR SELF-DESTRUCT).`, logType: 'INFO' });
        }
        anyInterceptorsRemoved = true;
        return false;
      }
      return true;
    });

    if (remainingInterceptors.length !== t.interceptors.length) {
      const newTrack = { ...t, interceptors: remainingInterceptors };
      updatedTracksList.push(newTrack);
      return newTrack;
    }
    return t;
  });

  if (anyDestroyed || anyInterceptorsRemoved) {
    let finalTracks = nextTracks;
    if (anyDestroyed) {
      finalTracks = nextTracks.filter(t => !destroyedIds.has(t.id));
    }
    
    tracks = {};
    finalTracks.forEach(t => tracks[t.id] = t);
    
    self.postMessage({
      type: 'REAPER_DELTAS',
      updatedTracks: updatedTracksList.filter(t => !destroyedIds.has(t.id)),
      removedTrackIds: Array.from(destroyedIds),
      events,
      sweepSimTime: lastSweepTime
    });
  }
}
