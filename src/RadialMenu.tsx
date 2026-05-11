import React, { useState, useEffect } from 'react';
import { useTrackStore } from './store';

interface RadialMenuProps {
  x: number;
  y: number;
  trackIds: string[];
  unackAlertsCount: number;
  onClose: () => void;
  onAction: (action: string) => void;
}

export const RadialMenu: React.FC<RadialMenuProps> = ({ x, y, trackIds, unackAlertsCount, onClose, onAction }) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  
  const tracks = useTrackStore(state => state.getAllTracks().filter(t => trackIds.includes(t.id)));
  const anyNonHostile = tracks.some(t => t.type !== 'HOSTILE');
  const weaponCapable = tracks.some(t => t.type === 'HOSTILE' || t.type === 'SUSPECT' || t.type === 'UNKNOWN');
  
  const slices: { id: string, label: string, color: string }[] = [];
  
  slices.push({ id: 'DROP', label: 'DROP', color: '#004466' });
  slices.push({ id: 'INTG', label: 'IFF', color: '#00AADD' });
  slices.push({ 
    id: 'DECL', 
    label: anyNonHostile ? 'DECLARE HOSTILE' : 'DOWNGRADE', 
    color: anyNonHostile ? '#FF3366' : '#FFCC00'
  });

  if (weaponCapable) {
    slices.push({ id: 'THAAD', label: 'ENGAGE THAAD', color: '#FF0033' });
    slices.push({ id: 'PAC-3', label: 'ENGAGE PAC-3', color: '#FF0033' });
    slices.push({ id: 'TAMIR', label: 'ENGAGE TAMIR', color: '#FF0033' });
  }

  if (unackAlertsCount > 0) {
    slices.push({ id: 'ACK', label: 'ACK ALERTS', color: '#FF3366' });
  }

  const SLICE_ANGLE = 360 / slices.length;
  const INNER_RADIUS = 40;
  const OUTER_RADIUS = 120;

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      const dist = Math.hypot(dx, dy);
      
      if (dist > INNER_RADIUS && dist <= OUTER_RADIUS + 20) {
        let angle = Math.atan2(dy, dx) * (180 / Math.PI);
        if (angle < 0) angle += 360;
        const adjustedAngle = (angle + SLICE_ANGLE / 2) % 360;
        const index = Math.floor(adjustedAngle / SLICE_ANGLE);
        setHoveredIndex(index);
      } else {
        setHoveredIndex(null);
      }
    };

    const openTime = Date.now();
    
    const handlePointerUp = (e: PointerEvent) => {
       const dx = e.clientX - x;
       const dy = e.clientY - y;
       const dist = Math.hypot(dx, dy);
       const elapsed = Date.now() - openTime;
       
       if (dist > INNER_RADIUS) {
         let angle = Math.atan2(dy, dx) * (180 / Math.PI);
         if (angle < 0) angle += 360;
         const adjustedAngle = (angle + SLICE_ANGLE / 2) % 360;
         const index = Math.floor(adjustedAngle / SLICE_ANGLE);
         
         if (slices[index]) {
           onAction(slices[index].id);
         }
         onClose();
       } else if (elapsed > 300) {
         onClose();
       }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [x, y, slices, onAction, onClose, SLICE_ANGLE]);

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
       <svg className="absolute w-full h-full" style={{ left: 0, top: 0 }}>
          <g transform={`translate(${x}, ${y})`}>
            {slices.map((slice, i) => {
               const startAngle = (i * SLICE_ANGLE - SLICE_ANGLE / 2) * (Math.PI / 180);
               const endAngle = (i * SLICE_ANGLE + SLICE_ANGLE / 2) * (Math.PI / 180);
               
               const x1 = Math.cos(startAngle) * OUTER_RADIUS;
               const y1 = Math.sin(startAngle) * OUTER_RADIUS;
               const x2 = Math.cos(endAngle) * OUTER_RADIUS;
               const y2 = Math.sin(endAngle) * OUTER_RADIUS;
               const ix1 = Math.cos(startAngle) * INNER_RADIUS;
               const iy1 = Math.sin(startAngle) * INNER_RADIUS;
               const ix2 = Math.cos(endAngle) * INNER_RADIUS;
               const iy2 = Math.sin(endAngle) * INNER_RADIUS;

               const largeArc = SLICE_ANGLE > 180 ? 1 : 0;
               const pathData = `M ${ix1} ${iy1} L ${x1} ${y1} A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 ${largeArc} 1 ${x2} ${y2} L ${ix2} ${iy2} A ${INNER_RADIUS} ${INNER_RADIUS} 0 ${largeArc} 0 ${ix1} ${iy1} Z`;

               const isHovered = hoveredIndex === i;
               
               const midAngle = i * SLICE_ANGLE * (Math.PI / 180);
               const lx = Math.cos(midAngle) * (INNER_RADIUS + (OUTER_RADIUS - INNER_RADIUS) / 2);
               const ly = Math.sin(midAngle) * (INNER_RADIUS + (OUTER_RADIUS - INNER_RADIUS) / 2);

               return (
                 <g key={slice.id}>
                   <path d={pathData} 
                         fill={isHovered ? slice.color : '#001A26'} 
                         stroke="#00E5FF" 
                         strokeWidth={1}
                         opacity={0.9} />
                   <text x={lx} y={ly} 
                         fill={isHovered ? '#00050A' : slice.color} 
                         fontSize="10" 
                         fontWeight="bold" 
                         textAnchor="middle" 
                         dominantBaseline="middle"
                         className="pointer-events-none tracking-wider">
                     {slice.label}
                   </text>
                 </g>
               );
            })}
            <circle cx="0" cy="0" r={INNER_RADIUS} fill="#00050A" stroke="#004466" strokeWidth={2} opacity={0.8} />
          </g>
       </svg>
    </div>
  );
};
