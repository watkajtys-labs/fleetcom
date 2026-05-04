import React, { useEffect, useRef } from 'react';
import { useTrackStore } from './store';
import { VS_TRACK, FS_TRACK, VS_VECTOR, FS_VECTOR, VS_GRID, FS_GRID, VS_HISTORY, FS_HISTORY } from './shaders';
import { createProgram } from './webgl-utils';

export default function WebGLMap({ 
  camera, 
  hookedTrackIds, 
  filters, 
  nowStore 
}: any) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const glRef = useRef<WebGL2RenderingContext | null>(null);
    const programsRef = useRef<any>({});
    
    // hit-testing state is handled in App.tsx now or we can export it.
    // wait, if App.tsx handles mouse events on the wrapper div, App.tsx can do hit testing!
    // But App.tsx doesn't know the interpolated positions easily without duplicating logic.
    // Let's implement hit testing in App.tsx by exporting a function from WebGLMap, or just do it in WebGLMap.
    // Actually, App.tsx wrapper div handles pointer events, so it's easiest if App.tsx continues to handle it.
    // We'll write the hit-test logic in App.tsx!

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const gl = canvas.getContext('webgl2', { antialias: true });
        if (!gl) return;
        glRef.current = gl;
        
        programsRef.current = {
            grid: createProgram(gl, VS_GRID, FS_GRID),
            track: createProgram(gl, VS_TRACK, FS_TRACK),
            vector: createProgram(gl, VS_VECTOR, FS_VECTOR),
            history: createProgram(gl, VS_HISTORY, FS_HISTORY)
        };
        
        const gridBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, gridBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
            -1,-1, 1,-1, -1,1,
            -1,1, 1,-1, 1,1
        ]), gl.STATIC_DRAW);
        programsRef.current.gridBuffer = gridBuffer;

        programsRef.current.trackBuffer = gl.createBuffer();
        programsRef.current.vectorBuffer = gl.createBuffer();
        programsRef.current.historyBuffer = gl.createBuffer();

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }, []);
    
    useEffect(() => {
        let reqId = 0;
        
        const render = () => {
            const gl = glRef.current;
            if (!gl) return;
            
            const displayWidth = (gl.canvas as HTMLCanvasElement).clientWidth;
            const displayHeight = (gl.canvas as HTMLCanvasElement).clientHeight;
            if (gl.canvas.width !== displayWidth || gl.canvas.height !== displayHeight) {
                gl.canvas.width = displayWidth;
                gl.canvas.height = displayHeight;
                gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
            }
            
            const state = useTrackStore.getState();
            const tracks = state.getAllTracks();
            const lastSweepTime = state.lastSweepTime;
            const currentSimTime = nowStore.now;
            const elapsed = (currentSimTime - lastSweepTime) / 1000.0;
            
            let trackData = [];
            let vectorData = [];
            let historyData = [];

            for (const t of tracks) {
                const isVisible = (
                  (filters.showUnknowns || (t.type !== 'UNKNOWN' && t.type !== 'PENDING')) &&
                  (filters.showFriends || t.type !== 'FRIEND') &&
                  (filters.showNeutrals || (t.type !== 'NEUTRAL' && t.type !== 'ASSUMED_FRIEND')) &&
                  (filters.showHostiles || (t.type !== 'HOSTILE' && t.type !== 'SUSPECT'))
                );
                
                const isHooked = hookedTrackIds.includes(t.id);
                if (!isVisible && !isHooked) continue;
                
                let typeVal = 4;
                if (t.type === 'FRIEND') typeVal = 0;
                else if (t.type === 'ASSUMED_FRIEND') typeVal = 1;
                else if (t.type === 'HOSTILE') typeVal = 2;
                else if (t.type === 'NEUTRAL') typeVal = 3;
                
                const isWeap = (t.category === 'TBM' || t.category === 'CM' || t.category === 'ROCKET') ? 1 : 0;

                trackData.push(t.x, t.y, t.hdg, t.spd, typeVal, t.coasting ? 1:0, isHooked ? 1:0, t.isFighter ? 1:0, isWeap);
                
                vectorData.push(t.x, t.y, t.hdg, t.spd, typeVal, t.coasting ? 1:0, 0); 
                vectorData.push(t.x, t.y, t.hdg, t.spd, typeVal, t.coasting ? 1:0, 1);
                
                for (let i=0; i<t.history.length; i++) {
                    const pos = t.history[i];
                    const op = 0.45 * Math.pow(1 - i / t.history.length, 1.2);
                    historyData.push(pos.x, pos.y, typeVal, op);
                }

                if (t.interceptors && t.interceptors.length > 0) {
                    for (const interceptor of t.interceptors) {
                        const age = currentSimTime - interceptor.engagementTime;
                        if (age < 0) continue;
                        
                        const progress = Math.min(1, Math.max(0, age / interceptor.interceptDuration));
                        const remainingTimeSecs = Math.max(0, (interceptor.interceptDuration - age) / 1000);
                        const totalTimeFromLastSweep = elapsed + remainingTimeSecs;
                        
                        const rad = t.hdg * Math.PI / 180;
                        const sinH = Math.sin(rad);
                        const cosH = Math.cos(rad);
                        const spdNmSec = t.spd / 3600;
                        
                        const expectedInterceptX = t.x + sinH * (spdNmSec * totalTimeFromLastSweep);
                        const expectedInterceptY = t.y - cosH * (spdNmSec * totalTimeFromLastSweep);
                        
                        const visualProgress = Math.pow(progress, 0.8);
                        let missileX = interceptor.launchPos.x + (expectedInterceptX - interceptor.launchPos.x) * visualProgress;
                        let missileY = interceptor.launchPos.y + (expectedInterceptY - interceptor.launchPos.y) * visualProgress;
                        
                        if (interceptor.isPkHit === false && progress > 0.85) {
                            const missProgress = (progress - 0.85) / 0.15;
                            missileX += Math.sin(interceptor.engagementTime) * 2.5 * missProgress;
                            missileY += Math.cos(interceptor.engagementTime) * 2.5 * missProgress;
                        }
                        
                        // Vector line (cyan color, type 3)
                        vectorData.push(interceptor.launchPos.x, interceptor.launchPos.y, 0, 0, 3, 1, 0); // pairing line start
                        vectorData.push(missileX, missileY, 0, 0, 3, 1, 0); // pairing line end
                        
                        // speed leader line (a bit longer)
                        vectorData.push(missileX, missileY, 0, 0, 3, 0, 0);
                        vectorData.push(expectedInterceptX, expectedInterceptY, 0, 0, 3, 0, 0);
                        
                        // We can draw a point for the missile itself (type 0 = friend)
                        trackData.push(missileX, missileY, 0, 0, 0, 0, 0, 0, 1);
                    }
                }
            }
            
            const numTracks = trackData.length / 9;
            const numVectors = vectorData.length / 7;
            const numHistory = historyData.length / 4;

            gl.bindBuffer(gl.ARRAY_BUFFER, programsRef.current.trackBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(trackData), gl.DYNAMIC_DRAW);
            
            gl.bindBuffer(gl.ARRAY_BUFFER, programsRef.current.vectorBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vectorData), gl.DYNAMIC_DRAW);
            
            gl.bindBuffer(gl.ARRAY_BUFFER, programsRef.current.historyBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(historyData), gl.DYNAMIC_DRAW);

            gl.clearColor(0.0, 0.0, 0.0, 0.0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            
            // GRID
            gl.useProgram(programsRef.current.grid);
            gl.bindBuffer(gl.ARRAY_BUFFER, programsRef.current.gridBuffer);
            const aPosGrid = gl.getAttribLocation(programsRef.current.grid, 'a_position');
            gl.enableVertexAttribArray(aPosGrid);
            gl.vertexAttribPointer(aPosGrid, 2, gl.FLOAT, false, 0, 0);
            gl.uniform3f(gl.getUniformLocation(programsRef.current.grid, 'u_camera'), camera.x, camera.y, camera.zoom);
            gl.uniform2f(gl.getUniformLocation(programsRef.current.grid, 'u_resolution'), gl.canvas.width, gl.canvas.height);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
            
            // HISTORY
            if (numHistory > 0) {
                gl.useProgram(programsRef.current.history);
                gl.bindBuffer(gl.ARRAY_BUFFER, programsRef.current.historyBuffer);
                const aPosH = gl.getAttribLocation(programsRef.current.history, 'a_position');
                const aTypeH = gl.getAttribLocation(programsRef.current.history, 'a_type');
                const aOpH = gl.getAttribLocation(programsRef.current.history, 'a_opacity');
                
                gl.enableVertexAttribArray(aPosH);
                gl.enableVertexAttribArray(aTypeH);
                gl.enableVertexAttribArray(aOpH);
                
                gl.vertexAttribPointer(aPosH, 2, gl.FLOAT, false, 16, 0);
                gl.vertexAttribPointer(aTypeH, 1, gl.FLOAT, false, 16, 8);
                gl.vertexAttribPointer(aOpH, 1, gl.FLOAT, false, 16, 12);
                
                gl.uniform3f(gl.getUniformLocation(programsRef.current.history, 'u_camera'), camera.x, camera.y, camera.zoom);
                gl.drawArrays(gl.POINTS, 0, numHistory);
            }

            // VECTORS
            if (numVectors > 0) {
                gl.useProgram(programsRef.current.vector);
                gl.bindBuffer(gl.ARRAY_BUFFER, programsRef.current.vectorBuffer);
                
                const locPos = gl.getAttribLocation(programsRef.current.vector, 'a_position');
                const locHdg = gl.getAttribLocation(programsRef.current.vector, 'a_hdg');
                const locSpd = gl.getAttribLocation(programsRef.current.vector, 'a_spd');
                const locType = gl.getAttribLocation(programsRef.current.vector, 'a_type');
                const locCoast = gl.getAttribLocation(programsRef.current.vector, 'a_isCoasting');
                const locEnd = gl.getAttribLocation(programsRef.current.vector, 'a_isEnd');
                
                [locPos, locHdg, locSpd, locType, locCoast, locEnd].forEach(loc => {
                    if(loc >= 0) gl.enableVertexAttribArray(loc);
                });
                
                gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 28, 0);
                gl.vertexAttribPointer(locHdg, 1, gl.FLOAT, false, 28, 8);
                gl.vertexAttribPointer(locSpd, 1, gl.FLOAT, false, 28, 12);
                gl.vertexAttribPointer(locType, 1, gl.FLOAT, false, 28, 16);
                gl.vertexAttribPointer(locCoast, 1, gl.FLOAT, false, 28, 20);
                gl.vertexAttribPointer(locEnd, 1, gl.FLOAT, false, 28, 24);
                
                gl.uniform3f(gl.getUniformLocation(programsRef.current.vector, 'u_camera'), camera.x, camera.y, camera.zoom);
                gl.uniform1f(gl.getUniformLocation(programsRef.current.vector, 'u_elapsed'), elapsed);
                
                gl.drawArrays(gl.LINES, 0, numVectors * 2);
            }

            // TRACKS
            if (numTracks > 0) {
                gl.useProgram(programsRef.current.track);
                gl.bindBuffer(gl.ARRAY_BUFFER, programsRef.current.trackBuffer);
                
                const locPos = gl.getAttribLocation(programsRef.current.track, 'a_position');
                const locHdg = gl.getAttribLocation(programsRef.current.track, 'a_hdg');
                const locSpd = gl.getAttribLocation(programsRef.current.track, 'a_spd');
                const locType = gl.getAttribLocation(programsRef.current.track, 'a_type');
                const locCoast = gl.getAttribLocation(programsRef.current.track, 'a_isCoasting');
                const locHook = gl.getAttribLocation(programsRef.current.track, 'a_isHooked');
                const locFig = gl.getAttribLocation(programsRef.current.track, 'a_isFighter');
                const locWeap = gl.getAttribLocation(programsRef.current.track, 'a_isWeapon');
                
                [locPos, locHdg, locSpd, locType, locCoast, locHook, locFig, locWeap].forEach(loc => {
                    if(loc >= 0) gl.enableVertexAttribArray(loc);
                });
                
                gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 36, 0);
                gl.vertexAttribPointer(locHdg, 1, gl.FLOAT, false, 36, 8);
                gl.vertexAttribPointer(locSpd, 1, gl.FLOAT, false, 36, 12);
                gl.vertexAttribPointer(locType, 1, gl.FLOAT, false, 36, 16);
                gl.vertexAttribPointer(locCoast, 1, gl.FLOAT, false, 36, 20);
                gl.vertexAttribPointer(locHook, 1, gl.FLOAT, false, 36, 24);
                gl.vertexAttribPointer(locFig, 1, gl.FLOAT, false, 36, 28);
                gl.vertexAttribPointer(locWeap, 1, gl.FLOAT, false, 36, 32);
                
                gl.uniform3f(gl.getUniformLocation(programsRef.current.track, 'u_camera'), camera.x, camera.y, camera.zoom);
                gl.uniform1f(gl.getUniformLocation(programsRef.current.track, 'u_elapsed'), elapsed);
                
                gl.drawArrays(gl.POINTS, 0, numTracks);
            }
            
            // update hooked texts
            hookedTrackIds.forEach((id: string) => {
                const t = state.tracks[id];
                if(!t) return;
                const rad = t.hdg * Math.PI / 180;
                const spdNmSec = t.spd / 3600;
                const cx = t.x + Math.sin(rad) * (spdNmSec * elapsed);
                const cy = t.y - Math.cos(rad) * (spdNmSec * elapsed);
                
                // map to ndc
                const ndcX = (cx - camera.x) * (camera.zoom / 50.0);
                const ndcY = -(cy - camera.y) * (camera.zoom / 50.0);
                
                // map to px
                const px = (ndcX + 1) / 2 * (gl.canvas as HTMLCanvasElement).clientWidth;
                const py = (-ndcY + 1) / 2 * (gl.canvas as HTMLCanvasElement).clientHeight;
                
                const el = document.getElementById(`hooked-text-${id}`);
                if (el) {
                    el.style.transform = `translate(${px + 15}px, ${py + 15}px)`;
                }
            });

            // update missile texts
            for (const t of tracks) {
                if (t.interceptors && t.interceptors.length > 0) {
                    for (const interceptor of t.interceptors) {
                        const age = currentSimTime - interceptor.engagementTime;
                        if (age < 0) continue;
                        const progress = Math.min(1, Math.max(0, age / interceptor.interceptDuration));
                        const remainingTimeSecs = Math.max(0, (interceptor.interceptDuration - age) / 1000);
                        const totalTimeFromLastSweep = elapsed + remainingTimeSecs;
                        
                        const rad = t.hdg * Math.PI / 180;
                        const expectedInterceptX = t.x + Math.sin(rad) * ((t.spd / 3600) * totalTimeFromLastSweep);
                        const expectedInterceptY = t.y - Math.cos(rad) * ((t.spd / 3600) * totalTimeFromLastSweep);
                        
                        const visualProgress = Math.pow(progress, 0.8);
                        let missileX = interceptor.launchPos.x + (expectedInterceptX - interceptor.launchPos.x) * visualProgress;
                        let missileY = interceptor.launchPos.y + (expectedInterceptY - interceptor.launchPos.y) * visualProgress;
                        
                        if (interceptor.isPkHit === false && progress > 0.85) {
                            const missProgress = (progress - 0.85) / 0.15;
                            missileX += Math.sin(interceptor.engagementTime) * 2.5 * missProgress;
                            missileY += Math.cos(interceptor.engagementTime) * 2.5 * missProgress;
                        }

                        const ndcX = (missileX - camera.x) * (camera.zoom / 50.0);
                        const ndcY = -(missileY - camera.y) * (camera.zoom / 50.0);
                        const px = (ndcX + 1) / 2 * (gl.canvas as HTMLCanvasElement).clientWidth;
                        const py = (-ndcY + 1) / 2 * (gl.canvas as HTMLCanvasElement).clientHeight;
                        
                        const el = document.getElementById(`missile-tti-${interceptor.id}`);
                        if (el) {
                            el.style.transform = `translate(${px}px, ${py - 20}px)`;
                            
                            const smoothTti = Math.max(0, interceptor.interceptTtl - elapsed);
                            el.textContent = `TTI: ${Math.ceil(smoothTti)}s`;
                            
                            const showTti = hookedTrackIds.includes(t.id) || age < 1500;
                            if (interceptor.isPkHit === false && progress > 0.9) {
                                el.style.display = 'none';
                            } else {
                                el.style.display = showTti ? '' : 'none';
                            }
                        }
                    }
                }
            }
        };

        const unsubTime = nowStore.subscribeTime(render);
        render();

        return () => {
            unsubTime();
        };
    }, [camera, filters, hookedTrackIds]);

    return (
        <div className="absolute inset-0 w-full h-full pointer-events-none z-0">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
            {hookedTrackIds.map((id: string) => {
                const track = useTrackStore.getState().tracks[id];
                if(!track) return null;
                
                let color = '#FFFF00';
                if (track.type === 'FRIEND') color = '#00FF33';
                else if (track.type === 'ASSUMED_FRIEND' || track.type === 'NEUTRAL') color = '#00FFFF';
                else if (track.type === 'HOSTILE') color = '#FF0000';
                else if (track.type === 'SUSPECT') color = '#FF8800';

                return (
                    <div key={id} id={`hooked-text-${id}`} className="absolute top-0 left-0" style={{ color, textShadow: '1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000', fontFamily: 'monospace', fontSize: '10px', pointerEvents: 'none', willChange: 'transform' }}>
                        <div className="font-bold">{track.threatName || track.id}</div>
                        <div>{track.alt >= 18000 ? `FL${Math.round(track.alt/100)}` : `${Math.round(track.alt)} FT`} / {Math.round(track.spd).toString().padStart(3, '0')}</div>
                        <div>TQ: {track.tq} {track.coasting ? 'CST' : ''}</div>
                    </div>
                );
            })}

            {/* Missile TTI overlays */}
            {useTrackStore.getState().getAllTracks().map(t => 
                (t.interceptors || []).map(interceptor => (
                    <div 
                        key={`tti-${interceptor.id}`} 
                        id={`missile-tti-${interceptor.id}`} 
                        className="absolute top-0 left-0" 
                        style={{ color: '#00E5FF', textShadow: '1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000', fontFamily: 'monospace', fontSize: '10px', pointerEvents: 'none', willChange: 'transform' }}
                    ></div>
                ))
            )}
        </div>
    );
}
