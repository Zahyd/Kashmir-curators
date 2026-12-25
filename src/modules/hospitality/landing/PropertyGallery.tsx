import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import useEmblaCarousel from 'embla-carousel-react';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import { useIsMobile } from '@/hooks/use-mobile';
import type { PartnerAccess } from './PartnerNavigation';

const properties = [
  { name: 'Luxury hotels', photo: 'lounge', category: 'HOTEL', caption: 'Manage room categories and arrivals', widths: [640, 1280, 1920] },
  { name: 'Boutique resorts', photo: 'riverside', category: 'HOTEL', caption: 'Plan for peak seasons', widths: [640, 1280, 1920] },
  { name: 'Heritage houseboats', photo: 'moored', category: 'HOMESTAY', caption: 'Confirm cabins on the lake', widths: [640, 1280] },
  { name: 'Homestays', photo: 'cottage', category: 'HOMESTAY', caption: 'Host guests in your own home', widths: [640, 1280] },
  { name: 'Mountain retreats', photo: 'hillside', category: 'HOTEL', caption: 'Prepare for winter arrivals', widths: [640, 1280] },
] as const;

export function PropertyGallery({ access }: { access: PartnerAccess }) {
  const mobile = useIsMobile();
  const reduced = useReducedMotion();
  const [viewport, api] = useEmblaCarousel({ active: mobile, align: 'start', duration: reduced ? 0 : 18 });
  const [position, setPosition] = useState(0);
  useEffect(() => {
    if (!api || !mobile) return;
    const update = () => setPosition(api.selectedScrollSnap());
    update();
    api.on('select', update).on('reInit', update);
    return () => { api.off('select', update).off('reInit', update); };
  }, [api, mobile]);

  return <section id="properties" className="kc-section kc-wrap crs-properties" aria-labelledby="properties-title">
    <div className="kc-heading">
      <h2 id="properties-title">A place for <em>every stay.</em></h2>
      <div className="flex gap-2 md:hidden">
        <button className="kc-circle" disabled={!position} aria-label="Previous property type" onClick={() => api?.scrollPrev()}><ArrowLeft/></button>
        <button className="kc-circle" disabled={position === properties.length-1} aria-label="Next property type" onClick={() => api?.scrollNext()}><ArrowRight/></button>
      </div>
    </div>
    <div className="crs-gallery-viewport" ref={viewport}>
      <div className="crs-gallery">
        {properties.map(({ name, photo, caption, category, widths }, i) => {
          const contents = <>
            <Landscape name={photo} widths={widths} sizes={i === 0 ? '(max-width:767px) 90vw, 38vw' : '(max-width:767px) 90vw, 30vw'}/>
            <div><h3>{name}</h3><p>{caption}</p></div>
            <span className="kc-circle"><ArrowUpRight aria-hidden="true"/></span>
            {!access.loading && <span className="sr-only"> — {access.label}</span>}
          </>;
          return access.loading ? <div key={name}>{contents}</div> :
            <Link key={name} to={access.canApply ? `${access.href}&category=${category}` : access.href}>{contents}</Link>;
        })}
      </div>
    </div>
  </section>;
}
