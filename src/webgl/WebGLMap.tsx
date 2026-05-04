import React, { useRef, useEffect, useLayoutEffect } from 'react';
import { TacticalRenderer } from './Renderer';
import { useTrackStore } from '../store';
import { nowStore } from '../App';

export const WebGLMap = React.memo(({ 
    camera, 
    hookedTrackIds, 
    filters,
    batteryPos,
    bullseyePos,
    defendedAssets,
    vectoringTrackId,
    selectionPolygon,
    splashes
}: any) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textCanvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<TacticalRenderer | null>(null);

  useEffect(() => {
    if (canvasRef.current && !rendererRef.current) {
      rendererRef.current = new TacticalRenderer(canvasRef.current);
    }
  }, []);

  useEffect(() => {
    const render = () => {
      if (!canvasRef.current || !textCanvasRef.current || !rendererRef.current) return;
      
      const width = canvasRef.current.clientWidth;
      const height = canvasRef.current.clientHeight;
      if (canvasRef.current.width !== width || canvasRef.current.height !== height) {
        canvasRef.current.width = width;
        canvasRef.current.height = height;
        textCanvasRef.current.width = width;
        textCanvasRef.current.height = height;
        rendererRef.current.engine.gl.viewport(0, 0, width, height);
      }

      const state = useTrackStore.getState();
      const now = nowStore.now;
      
      rendererRef.current.render(
          state.tracks,
          camera,
          width,
          height,
          hookedTrackIds,
          filters,
          state.lastSweepTime,
          now,
          defendedAssets,
          batteryPos,
          bullseyePos
      );

      // --- TEXT RENDERING on 2D CANVAS ---
      const ctx = textCanvasRef.current.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      
      // Calculate transform exactly like vertex shader
      // WebGL Ortho matrix maps [left, right] to [-1, 1].
      // For Canvas2D, we map world coords to pixel coords.
      const scaleFactor = Math.max(width, height) / (100 / camera.zoom);
      const visibleWorldWidth = width / scaleFactor;
      const visibleWorldHeight = height / scaleFactor;
      
      const left = camera.x - visibleWorldWidth / 2;
      const top = camera.y - visibleWorldHeight / 2;

      ctx.save();
      // Translate to screen coords
      // formula: pixel_x = (world_x - left) * scaleFactor
      ctx.scale(scaleFactor, scaleFactor);
      ctx.translate(-left, -top);

      ctx.font = `bold ${0.7/camera.zoom}px monospace`;
      ctx.fillStyle = '#00FFFF'; // default
      ctx.textBaseline = 'top';
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 0;
      
      const elapsedSinceLastSweep = (now - state.lastSweepTime) / 1000;

      // Draw hook block text
      for (const trackId of hookedTrackIds) {
          const track = state.tracks[trackId];
          if (!track || track.detected === false) continue;
          
          let color = '#FFFF00'; 
          if (track.type === 'FRIEND') color = '#00FF33'; 
          else if (track.type === 'ASSUMED_FRIEND' || track.type === 'NEUTRAL') color = '#00FFFF';
          else if (track.type === 'HOSTILE') color = '#FF0000';
          else if (track.type === 'SUSPECT') color = '#FF8800';
          ctx.fillStyle = color;

          const rad = track.hdg * (Math.PI / 180);
          const spdNmSec = track.spd / 3600;
          const smoothX = track.x + Math.sin(rad) * (spdNmSec * elapsedSinceLastSweep);
          const smoothY = track.y - Math.cos(rad) * (spdNmSec * elapsedSinceLastSweep);

          const tx = smoothX + 2.2/camera.zoom;
          const ty = smoothY + 2.2/camera.zoom;

          // Shadow hack: draw text 4 times offset
          ctx.shadowOffsetX = 1/scaleFactor; ctx.shadowOffsetY = 1/scaleFactor; ctx.fillText(track.threatName || track.id, tx, ty);
          ctx.shadowOffsetX = -1/scaleFactor; ctx.shadowOffsetY = -1/scaleFactor; ctx.fillText(track.threatName || track.id, tx, ty);
          ctx.shadowOffsetX = 1/scaleFactor; ctx.shadowOffsetY = -1/scaleFactor; ctx.fillText(track.threatName || track.id, tx, ty);
          ctx.shadowOffsetX = -1/scaleFactor; ctx.shadowOffsetY = 1/scaleFactor; ctx.fillText(track.threatName || track.id, tx, ty);
          
          ctx.shadowColor = 'transparent';
          ctx.fillText(track.threatName || track.id, tx, ty);

          const l2 = track.alt >= 18000 ? `FL${Math.round(track.alt/100)}` : `${Math.round(track.alt)} FT`;
          const l2full = `${l2} / ${Math.round(track.spd).toString().padStart(3, '0')}`;
          ctx.shadowColor = '#000'; ctx.shadowOffsetX = 1/scaleFactor; ctx.shadowOffsetY = 1/scaleFactor;
          ctx.fillText(l2full, tx, ty + 1.0/camera.zoom); ctx.shadowColor='transparent'; ctx.fillText(l2full, tx, ty + 1.0/camera.zoom);

          const l3 = `TQ: ${track.tq} ${track.coasting ? 'CST' : ''}`;
          ctx.shadowColor = '#000'; ctx.shadowOffsetX = 1/scaleFactor; ctx.shadowOffsetY = 1/scaleFactor;
          ctx.fillText(l3, tx, ty + 2.0/camera.zoom); ctx.shadowColor='transparent'; ctx.fillText(l3, tx, ty + 2.0/camera.zoom);
      }
      
      // Draw map text (Oman, Iran, etc)
      ctx.fillStyle = 'rgba(102, 102, 102, 0.8)';
      ctx.font = `${0.8/camera.zoom}px monospace`;
      
      ctx.save();
      ctx.translate(95, -5);
      ctx.rotate(30 * Math.PI/180);
      ctx.fillText("OMAN (MUSANDAM)", 0, 0);
      ctx.restore();

      ctx.save();
      ctx.translate(60, 160);
      ctx.rotate(-50 * Math.PI/180);
      ctx.font = `${1.0/camera.zoom}px monospace`;
      ctx.fillText("OMAN", 0, 0);
      ctx.restore();

      ctx.save();
      ctx.translate(-20, -80);
      ctx.rotate(-15 * Math.PI/180);
      ctx.font = `${1.0/camera.zoom}px monospace`;
      ctx.fillText("IRAN (MAINLAND)", 0, 0);
      ctx.restore();

      ctx.save();
      ctx.translate(110, 70);
      ctx.rotate(75 * Math.PI/180);
      ctx.font = `${0.8/camera.zoom}px monospace`;
      ctx.fillText("HAJAR MOUNTAINS", 0, 0);
      ctx.restore();

      // Battery text
      ctx.fillStyle = 'rgba(0, 255, 255, 0.8)';
      ctx.font = `${0.8/camera.zoom}px monospace`;
      ctx.fillText("BATTERY", batteryPos.x + 1.5/camera.zoom, batteryPos.y - 0.2/camera.zoom);

      ctx.fillStyle = 'rgba(0, 255, 255, 0.8)';
      ctx.font = `${0.6/camera.zoom}px monospace`;
      ctx.fillText("BULLSEYE", bullseyePos.x + 2.5, bullseyePos.y - 0.2);
      
      // Range rings text
      ctx.fillStyle = 'rgba(0, 229, 255, 0.7)';
      ctx.font = `bold ${1.5/camera.zoom}px monospace`;
      ctx.fillText("10NM", batteryPos.x + 1.5, batteryPos.y - 10 - 0.5/camera.zoom);
      ctx.fillText("20NM", batteryPos.x + 1.5, batteryPos.y - 20 - 0.5/camera.zoom);
      ctx.fillText("50NM", batteryPos.x + 1.5, batteryPos.y - 50 - 0.5/camera.zoom);
      ctx.fillText("100NM", batteryPos.x + 1.5, batteryPos.y - 100 - 0.5/camera.zoom);

      // WEZ text
      ctx.font = `${0.6/camera.zoom}px monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 0, 0, 0.5)'; ctx.fillText("IRON DOME WEZ", batteryPos.x, batteryPos.y - 35.5);
      ctx.fillStyle = 'rgba(255, 255, 0, 0.5)'; ctx.fillText("PAC-3 WEZ", batteryPos.x, batteryPos.y - 40.5);
      ctx.fillStyle = 'rgba(255, 0, 255, 0.5)'; ctx.fillText("THAAD WEZ", batteryPos.x, batteryPos.y - 98);

      // Assets text
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(0, 229, 255, 0.7)';
      ctx.font = `${0.6/camera.zoom}px monospace`;
      for(const key in defendedAssets) {
          const a = defendedAssets[key];
          ctx.fillText(a.name, a.x + 1.2/camera.zoom, a.y - 0.2/camera.zoom);
          if (a.hasCram) {
              ctx.font = `${0.5/camera.zoom}px monospace`;
              ctx.fillStyle = 'rgba(0, 229, 255, 0.5)';
              ctx.textAlign = 'center';
              ctx.fillText("C-RAM", a.x, a.y - 2.8);
              ctx.textAlign = 'left';
              ctx.fillStyle = 'rgba(0, 229, 255, 0.7)';
              ctx.font = `${0.6/camera.zoom}px monospace`;
          }
      }

      // --- DYNAMIC OVERLAYS ---
      // Fighter Waypoints
      ctx.lineWidth = 0.08 / camera.zoom;
      for (const t of Object.values(state.tracks)) {
          if (t.isFighter && t.targetWaypoint) {
              ctx.strokeStyle = t.isRTB ? 'rgba(255, 204, 0, 0.3)' : 'rgba(0, 229, 255, 0.3)';
              ctx.setLineDash([0.4/camera.zoom, 0.6/camera.zoom]);
              ctx.beginPath();
              ctx.moveTo(t.x, t.y);
              ctx.lineTo(t.targetWaypoint.x, t.targetWaypoint.y);
              ctx.stroke();

              ctx.strokeStyle = 'rgba(0, 229, 255, 1.0)';
              ctx.setLineDash([]);
              ctx.lineWidth = 0.2 / camera.zoom;
              ctx.beginPath();
              ctx.arc(t.targetWaypoint.x, t.targetWaypoint.y, 0.8/camera.zoom, 0, Math.PI * 2);
              ctx.stroke();

              if (t.patrolWaypoint && !t.isRTB) {
                  const px = t.patrolWaypoint.x;
                  const py = t.patrolWaypoint.y;
                  ctx.beginPath();
                  ctx.moveTo(px - 0.8/camera.zoom, py);
                  ctx.lineTo(px + 0.8/camera.zoom, py);
                  ctx.moveTo(px, py - 0.8/camera.zoom);
                  ctx.lineTo(px, py + 0.8/camera.zoom);
                  ctx.stroke();
              }
          }
      }

      // Selection Polygon
      if (selectionPolygon && selectionPolygon.length > 1) {
          ctx.beginPath();
          ctx.moveTo(selectionPolygon[0].x, selectionPolygon[0].y);
          for(let i=1; i<selectionPolygon.length; i++) {
              ctx.lineTo(selectionPolygon[i].x, selectionPolygon[i].y);
          }
          ctx.fillStyle = 'rgba(0, 255, 255, 0.1)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(0, 255, 255, 1.0)';
          ctx.lineWidth = 0.2 / camera.zoom;
          ctx.setLineDash([0.5 / camera.zoom, 0.5 / camera.zoom]);
          ctx.stroke();
          ctx.setLineDash([]);
      }

      // Splashes
      if (splashes) {
          for (const s of splashes) {
              const x = s.x;
              const y = s.y;
              ctx.strokeStyle = '#FF0033';
              
              if (s.isCrash) {
                  ctx.lineWidth = 0.4 / camera.zoom;
                  ctx.beginPath(); ctx.moveTo(x - 1.5/camera.zoom, y - 1.5/camera.zoom); ctx.lineTo(x + 1.5/camera.zoom, y + 1.5/camera.zoom); ctx.stroke();
                  ctx.beginPath(); ctx.moveTo(x + 1.5/camera.zoom, y - 1.5/camera.zoom); ctx.lineTo(x - 1.5/camera.zoom, y + 1.5/camera.zoom); ctx.stroke();
                  ctx.lineWidth = 0.2 / camera.zoom;
                  ctx.beginPath(); ctx.arc(x, y, 2.0/camera.zoom, 0, Math.PI*2); ctx.stroke();
              } else {
                  ctx.lineWidth = 0.2 / camera.zoom;
                  ctx.beginPath(); ctx.moveTo(x - 0.4/camera.zoom, y - 0.4/camera.zoom); ctx.lineTo(x + 0.4/camera.zoom, y + 0.4/camera.zoom); ctx.stroke();
                  ctx.beginPath(); ctx.moveTo(x + 0.4/camera.zoom, y - 0.4/camera.zoom); ctx.lineTo(x - 0.4/camera.zoom, y + 0.4/camera.zoom); ctx.stroke();
                  ctx.beginPath(); ctx.arc(x, y, 0.8/camera.zoom, 0, Math.PI*2); ctx.stroke();
              }
          }
      }

      // Ghost Vector Line
      if (vectoringTrackId) {
          const t = state.tracks[vectoringTrackId];
          const m = nowStore.getMouseSnapshot();
          if (t && m && (m.x !== 0 || m.y !== 0)) {
              ctx.strokeStyle = 'rgba(0, 229, 255, 0.5)';
              ctx.lineWidth = 0.1 / camera.zoom;
              ctx.setLineDash([0.4/camera.zoom, 0.4/camera.zoom]);
              ctx.beginPath();
              ctx.moveTo(t.x, t.y);
              ctx.lineTo(m.x, m.y);
              ctx.stroke();
              ctx.setLineDash([]);
              
              // Crosshair
              ctx.beginPath();
              ctx.moveTo(m.x - 1/camera.zoom, m.y); ctx.lineTo(m.x + 1/camera.zoom, m.y);
              ctx.moveTo(m.x, m.y - 1/camera.zoom); ctx.lineTo(m.x, m.y + 1/camera.zoom);
              ctx.stroke();
          }
      }

      ctx.restore();
    };

    render();
    return nowStore.subscribeTime(render);
  }, [camera, hookedTrackIds, filters, batteryPos, bullseyePos, defendedAssets, vectoringTrackId, selectionPolygon, splashes]);

  return (
    <>
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full z-0 opacity-80" />
      <canvas ref={textCanvasRef} className="absolute inset-0 w-full h-full z-10 pointer-events-none" />
    </>
  );
});
