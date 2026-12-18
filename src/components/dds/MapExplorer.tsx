import React from 'react';
import { MapPin, Mountain, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ValleyNode {
  name: string;
  x: number;
  y: number;
  elevation: string;
  note: string;
}

const VALLEY_NODES: ValleyNode[] = [
  { name: 'Gurez Valley', x: 46, y: 15, elevation: '2,400m', note: 'Kishenganga alpine frontier' },
  { name: 'Sonamarg', x: 69, y: 31, elevation: '2,730m', note: 'Thajiwas glacier & Zoji La gateway' },
  { name: 'Gulmarg', x: 24, y: 42, elevation: '2,650m', note: 'Apharwat Gondola & ski bowls' },
  { name: 'Srinagar', x: 47, y: 48, elevation: '1,585m', note: 'Dal & Nigeen Heritage Houseboats' },
  { name: 'Doodhpathri', x: 30, y: 63, elevation: '2,730m', note: 'Pine pasture & glacial streams' },
  { name: 'Yusmarg', x: 42, y: 76, elevation: '2,396m', note: 'Doodhganga cedar forest meadow' },
  { name: 'Pahalgam', x: 74, y: 69, elevation: '2,130m', note: 'Lidder River, Betaab & Aru Valleys' },
];

interface MapExplorerProps {
  selectedDestination?: string;
  onSelectDestination: (destination: string) => void;
  countsByDestination?: Record<string, number>;
  className?: string;
}

export const MapExplorer: React.FC<MapExplorerProps> = ({
  selectedDestination = '',
  onSelectDestination,
  countsByDestination = {},
  className,
}) => {
  const activeNode = VALLEY_NODES.find(
    (node) => node.name.toLowerCase() === selectedDestination.toLowerCase()
  );

  return (
    <section
      aria-label="Kashmir Valley topographic corridor selector"
      className={cn(
        'rounded-2xl border dds-hairline bg-[#101714] text-[#FAF9F6] overflow-hidden grid grid-cols-1 lg:grid-cols-12',
        className
      )}
    >
      {/* Topographic SVG Canvas */}
      <div className="lg:col-span-7 relative min-h-[300px] sm:min-h-[360px] bg-gradient-to-br from-[#101714] via-[#13241E] to-[#163D32] p-5">
        <div className="flex items-center justify-between text-xs text-white/75 mb-2 relative z-10">
          <span className="font-mono uppercase tracking-[0.16em] text-[#E4B169]">
            Kashmir Valley Corridors
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono">
            <Mountain className="w-3.5 h-3.5 text-[#E4B169]" aria-hidden="true" />
            Select sector to filter inventory
          </span>
        </div>

        <svg
          viewBox="0 0 100 92"
          aria-hidden="true"
          className="w-full h-[250px] sm:h-[300px] select-none"
        >
          {/* Stylized Contour Lines */}
          <path
            d="M8,22 Q32,10 54,18 T92,26"
            fill="none"
            stroke="rgba(250,249,246,0.08)"
            strokeWidth="0.4"
          />
          <path
            d="M6,44 Q28,32 50,46 T94,48"
            fill="none"
            stroke="rgba(250,249,246,0.1)"
            strokeWidth="0.4"
          />
          <path
            d="M12,70 Q38,56 58,72 T90,68"
            fill="none"
            stroke="rgba(250,249,246,0.08)"
            strokeWidth="0.4"
          />
          {/* Main Road Spine from Srinagar Hub */}
          <line x1="47" y1="48" x2="24" y2="42" stroke="rgba(198,139,60,0.45)" strokeWidth="0.6" strokeDasharray="1.5 1.5" />
          <line x1="47" y1="48" x2="69" y2="31" stroke="rgba(198,139,60,0.45)" strokeWidth="0.6" strokeDasharray="1.5 1.5" />
          <line x1="47" y1="48" x2="74" y2="69" stroke="rgba(198,139,60,0.45)" strokeWidth="0.6" strokeDasharray="1.5 1.5" />
          <line x1="47" y1="48" x2="46" y2="15" stroke="rgba(250,249,246,0.22)" strokeWidth="0.5" strokeDasharray="1.2 1.2" />
          <line x1="47" y1="48" x2="30" y2="63" stroke="rgba(250,249,246,0.22)" strokeWidth="0.5" strokeDasharray="1.2 1.2" />
          <line x1="47" y1="48" x2="42" y2="76" stroke="rgba(250,249,246,0.22)" strokeWidth="0.5" strokeDasharray="1.2 1.2" />
        </svg>

        {/* Accessible Interactive Pin Overlays */}
        <div className="absolute inset-0 top-10">
          {VALLEY_NODES.map((node) => {
            const isSelected = node.name.toLowerCase() === selectedDestination.toLowerCase();
            const count = countsByDestination[node.name];
            return (
              <button
                key={node.name}
                type="button"
                onClick={() => onSelectDestination(isSelected ? '' : node.name)}
                style={{ left: `${node.x}%`, top: `${node.y}%` }}
                className={cn(
                  'absolute -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg text-xs font-semibold border dds-transition dds-focus-ring inline-flex items-center gap-1.5 whitespace-nowrap',
                  isSelected
                    ? 'bg-[#C68B3C] text-[#101714] border-[#C68B3C] shadow-md z-20 scale-105'
                    : 'bg-[#101714]/85 text-[#FAF9F6] border-white/20 hover:border-[#E4B169] z-10'
                )}
              >
                <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{node.name}</span>
                {typeof count === 'number' && count > 0 && (
                  <span className="font-mono text-[10px] opacity-80">({count})</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Corridor Inspector Sidebar */}
      <div className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between bg-[#151F1B] border-t lg:border-t-0 lg:border-l border-white/10 space-y-5">
        <div className="space-y-3">
          <p className="text-[11px] font-mono uppercase tracking-widest text-[#E4B169]">
            {activeNode ? `${activeNode.elevation} Altitude Corridor` : 'All Kashmir Valley'}
          </p>
          <h3 className="dds-editorial-title text-2xl sm:text-3xl text-[#FAF9F6]">
            {activeNode ? activeNode.name : 'Srinagar to High Alpine Passes'}
          </h3>
          <p className="text-xs sm:text-sm text-white/75 leading-relaxed">
            {activeNode
              ? `${activeNode.note}. Filter packages, boutique stays, experiences, and winter-ready 4x4 routes originating or terminating in ${activeNode.name}.`
              : 'Tap any sector pin on the valley diagram to synchronize live marketplace listings, operator availability, and seasonal access.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2">
          {VALLEY_NODES.slice(0, 6).map((node) => {
            const selected = node.name.toLowerCase() === selectedDestination.toLowerCase();
            return (
              <button
                key={node.name}
                type="button"
                onClick={() => onSelectDestination(selected ? '' : node.name)}
                className={cn(
                  'px-3 py-2 rounded-lg text-left border text-xs dds-transition dds-focus-ring flex items-center justify-between',
                  selected
                    ? 'bg-[#2A6B57] border-[#4ADE80]/40 text-white font-semibold'
                    : 'bg-white/5 border-white/10 text-white/80 hover:bg-white/10'
                )}
              >
                <span className="truncate">{node.name}</span>
                <ArrowRight className="w-3 h-3 shrink-0 opacity-70" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
