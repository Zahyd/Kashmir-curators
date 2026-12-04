import heroImage from '@/assets/kashmir-hero-new.webp';
import srinagarImg from '@/assets/kashmir-hero-new.webp';
import gulmargImg from '@/assets/gulmarg.webp';
import pahalgamImg from '@/assets/pahalgam.webp';

export interface DestinationItem {
  id: string;
  name: string;
  image: string;
  tagline: string;
  desc: string;
  altitude?: string;
  driveTime?: string;
  bestSeason?: string;
  startingPriceInr?: number;
  highlights?: string[];
  colSpan?: string;
  rowSpan?: string;
  isActive?: boolean;
}

export interface B2BPillar {
  title: string;
  desc: string;
  highlight: string;
  icon: string;
}

export interface AuthenticityFeature {
  icon: string;
  title: string;
  description: string;
  badge: string;
}

export interface PageSectionConfig {
  id: string;
  name: string;
  isVisible: boolean;
  order: number;
}

export interface ActivityItem {
  id: string;
  title: string;
  location: string;
  duration: string;
  price: number;
  category: string;
  badge: string;
  image: string;
  description: string;
  isActive: boolean;
}

export interface CouponItem {
  id: string;
  code: string;
  title: string;
  discountType: 'PERCENTAGE' | 'FLAT';
  discountValue: number;
  maxDiscount?: number;
  minOrderValue?: number;
  validUntil: string;
  usageLimit?: number;
  usedCount?: number;
  isActive: boolean;
}

export interface LandingAdvisoryItem {
  id: string;
  location: string;
  status: string;
  severity: string;
  category?: string;
  message: string;
  recommendedAction?: string | null;
  emergencyModeActive?: boolean;
  lastUpdated?: string;
}

export interface LandingLiveSummary {
  packagesCount: number;
  hotelsCount: number;
  cabsCount: number;
  approvedAgentsCount: number;
  testimonialsCount: number;
  averageRating: number;
  minPackagePrice: number;
  minHotelPrice: number;
  minCabPerKm: number;
  advisoriesCount: number;
  emergencyModeActive: boolean;
  advisories: LandingAdvisoryItem[];
  syncedAt?: string;
}

export interface RecentBookingFeedItem {
  id: string;
  message: string;
  details: string;
  createdAt: string;
}

export interface WeatherPromoAlert {
  destination: string;
  temperature: number;
  condition: string;
  isSnowing: boolean;
  marketingHook: string;
}

export const DEFAULT_DESTINATIONS: DestinationItem[] = [
  {
    id: 'dest-1',
    name: 'Srinagar',
    image: srinagarImg,
    tagline: 'The City of Eternal Lakes',
    desc: 'Venice of the East, where cedarwood heritage houseboats float on mirror-still Dal & Nigeen waters.',
    altitude: '1,585m',
    driveTime: '20 min from SXR',
    bestSeason: 'Year-Round',
    startingPriceInr: 18500,
    highlights: ['Nigeen Cedar Houseboats', 'Private Sunset Shikara', 'Mughal Heritage Gardens'],
    colSpan: 'col-span-1 md:col-span-2',
    rowSpan: 'row-span-1 md:row-span-2',
    isActive: true,
  },
  {
    id: 'dest-2',
    name: 'Gulmarg',
    image: gulmargImg,
    tagline: 'The Alpine Sanctuary',
    desc: 'Asia’s premier powder ski destination with Apharwat Gondola Phase 2 & pine-clad luxury chalets.',
    altitude: '2,650m',
    driveTime: '1.5 hrs from SXR',
    bestSeason: 'Dec – May & Jul',
    startingPriceInr: 26500,
    highlights: ['Gondola Ph 1 & 2 Fast-Track', '4x4 Snow-Chain Fleet', 'Ski-In Boutique Chalets'],
    colSpan: 'col-span-1 md:col-span-2',
    rowSpan: 'row-span-1',
    isActive: true,
  },
  {
    id: 'dest-3',
    name: 'Pahalgam',
    image: pahalgamImg,
    tagline: 'The Valley of Quietude',
    desc: 'Emerald Lidder riverbanks, Betaab cinema meadows, and private riverside pine estates.',
    altitude: '2,130m',
    driveTime: '2.5 hrs from SXR',
    bestSeason: 'Mar – Nov',
    startingPriceInr: 22000,
    highlights: ['Aru & Betaab Valleys', 'Lidder Riverside Cottages', 'Pampore Saffron En-route'],
    colSpan: 'col-span-1 md:col-span-1',
    rowSpan: 'row-span-1',
    isActive: true,
  },
  {
    id: 'dest-4',
    name: 'Sonamarg',
    image: 'https://images.unsplash.com/photo-1595932594611-6beec02f61aa?w=800',
    tagline: 'The Meadow of Gold',
    desc: 'Towering Himalayan glaciers, Thajiwas alpine trails, and high-altitude Sindh river valleys.',
    altitude: '2,730m',
    driveTime: '2.5 hrs from SXR',
    bestSeason: 'Apr – Oct',
    startingPriceInr: 23500,
    highlights: ['Thajiwas Glacier Trail', 'Zero Point Zojila Corridor', 'Sindh Riverfront Camps'],
    colSpan: 'col-span-1 md:col-span-1',
    rowSpan: 'row-span-1',
    isActive: true,
  },
  {
    id: 'dest-5',
    name: 'Doodhpathri',
    image: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=900',
    tagline: 'The Valley of Milk',
    desc: 'Untouched velvety meadows, crystal Shaliganga streams, and crowd-free alpine serenity.',
    altitude: '2,730m',
    driveTime: '1.5 hrs from SXR',
    bestSeason: 'Apr – Nov',
    startingPriceInr: 19500,
    highlights: ['Shaliganga Stream Picnics', 'Diskhal Alpine Ridge', 'Zero-Crowd Pine Meadows'],
    colSpan: 'col-span-1 md:col-span-2',
    rowSpan: 'row-span-1',
    isActive: true,
  },
];

export const DEFAULT_PAGE_SECTIONS: PageSectionConfig[] = [
  { id: 'hero', name: 'Hero & Search Tabs', isVisible: true, order: 1 },
  { id: 'radar', name: 'Valley Radar & Live Ticker', isVisible: true, order: 2 },
  { id: 'destinations', name: 'Signature Locations Grid', isVisible: true, order: 3 },
  { id: 'featuredPackages', name: 'Curated Luxury Packages', isVisible: true, order: 4 },
  { id: 'fleet', name: 'VIP Chauffeur Fleet & 4x4 Transit', isVisible: true, order: 5 },
  { id: 'b2bPartner', name: 'B2B Partner & Travel Agent OS', isVisible: true, order: 6 },
  { id: 'authenticity', name: 'Craftsmanship & Authenticity', isVisible: true, order: 7 },
  { id: 'testimonials', name: 'Guest Reviews & Testimonials', isVisible: true, order: 8 },
  { id: 'faqs', name: 'Collapsible FAQ Knowledgebase', isVisible: true, order: 9 },
  { id: 'closingCta', name: 'Closing Consultation CTA', isVisible: true, order: 10 },
];

export function buildLandingContentViewModel(
  content: Record<string, any> = {},
  liveSummary?: LandingLiveSummary | null
) {
  const cmsStat1Val = content?.hero?.content?.stat1_value;
  const cmsStat2Val = content?.hero?.content?.stat2_value;
  const cmsStat3Val = content?.hero?.content?.stat3_value;
  const isCustomStat1 = Boolean(cmsStat1Val && cmsStat1Val !== '1,200+');
  const isCustomStat2 = Boolean(cmsStat2Val && cmsStat2Val !== '4.95');
  const isCustomStat3 = Boolean(cmsStat3Val && cmsStat3Val !== '24/7');

  const partnerAssetsCount = liveSummary ? liveSummary.hotelsCount + liveSummary.cabsCount : 0;

  const hero = {
    title: content?.hero?.title || 'Beyond the Ordinary',
    subtitle:
      content?.hero?.subtitle ||
      'Experience Kashmir as it was meant to be seen: private curated expeditions, audited luxury stays, and direct 4x4 ground execution.',
    imageUrl: content?.hero?.image_url || heroImage,
    badgeText: content?.hero?.content?.badge_text || 'Valley Operations Telemetry 2026',
    ctaText: content?.hero?.content?.cta_text || 'Build My Itinerary',
    ctaPhone: content?.hero?.content?.cta_phone || '+91 91037 98448',
    enabledTabs: content?.hero?.content?.enabled_tabs || ['packages', 'hotels', 'cabs', 'flights', 'bus'],
    stats: [
      {
        value: isCustomStat1
          ? cmsStat1Val
          : liveSummary?.packagesCount
            ? `${liveSummary.packagesCount}+`
            : '1,200+',
        label: isCustomStat1
          ? content?.hero?.content?.stat1_label || 'Elite Curations'
          : liveSummary?.packagesCount
            ? 'Curated Collections'
            : 'Elite Curations',
      },
      {
        value: isCustomStat2
          ? cmsStat2Val
          : liveSummary?.averageRating
            ? `${liveSummary.averageRating.toFixed(2)}★`
            : '4.95★',
        label: isCustomStat2
          ? content?.hero?.content?.stat2_label || 'Satisfaction Index'
          : 'Verified Satisfaction',
      },
      {
        value: isCustomStat3
          ? cmsStat3Val
          : partnerAssetsCount > 0
            ? `${partnerAssetsCount}+`
            : '24/7',
        label: isCustomStat3
          ? content?.hero?.content?.stat3_label || 'Concierge Protocol'
          : partnerAssetsCount > 0
            ? 'Audited Estates & 4x4s'
            : 'Concierge Protocol',
      },
    ],
  };

  const ticker = {
    isEnabled: content?.ticker?.content?.is_enabled ?? true,
    speed: content?.ticker?.content?.speed ?? 35,
    badgeText: content?.ticker?.content?.badge_text || 'LIVE OS FEED',
    announcements: content?.ticker?.content?.announcements || [
      'NH44 Jammu-Srinagar Highway: All corridors open with normal 4x4 movement.',
      'Gulmarg Phase 1 & 2 Gondola operating smoothly. Clear alpine forecast.',
      'Dal Lake & Nigeen Lake: Heritage houseboat check-ins on schedule.',
      'Pahalgam–Aru–Chandanwari route verified clear for tourist transit.',
    ],
  };

  const destinations = {
    title: content?.destinations?.title || 'Signature Locations',
    subtitle:
      content?.destinations?.subtitle ||
      'Five signature Kashmir valleys — from mirror-still Dal & Nigeen waters to Gulmarg’s high-altitude ski ridges and Doodhpathri meadows.',
    badgeText: content?.destinations?.content?.badge_text || 'Curated Geography',
    items:
      content?.destinations?.content?.items && content.destinations.content.items.length > 0
        ? content.destinations.content.items
        : DEFAULT_DESTINATIONS,
  };

  const featuredPackagesSection = {
    badgeText: content?.featuredPackagesSection?.content?.badge_text || 'Seasonal Selections',
    title: content?.featuredPackagesSection?.title || 'Private Collections',
    subtitle:
      content?.featuredPackagesSection?.subtitle ||
      'Exclusive itineraries engineered for transparent pricing, audited stays, and precision in every mountain mile.',
    viewAllText: content?.featuredPackagesSection?.content?.view_all_text || 'Explore Entire Portfolio',
  };

  const b2bSection = {
    badgeText: content?.b2bSection?.content?.badge_text || 'Kashmir Curators B2B Travel OS',
    title: content?.b2bSection?.title || 'Direct Kashmir Supply & White-Label CRM',
    subtitle:
      content?.b2bSection?.subtitle ||
      'Replace fragmented local brokers with contracted wholesale rates, real-time room inventory, and instant agency-branded quotes.',
    pillars: content?.b2bSection?.content?.pillars || [
      {
        title: 'Contracted B2B Net Rates',
        desc: 'Wholesale tariffs across Dal Lake houseboats, Gulmarg ski chalets, and 4x4 snow fleets with zero middleman markups.',
        highlight: 'Locked seasonal pricing',
        icon: 'Landmark',
      },
      {
        title: 'White-Label Quote Studio',
        desc: 'Build day-wise custom itineraries with your agency logo, contact details, and configurable margin in under 60 seconds.',
        highlight: 'Instant PDF & web quote',
        icon: 'Sparkles',
      },
      {
        title: 'Zero Union Disruption Hub',
        desc: 'Live valley road radar, dynamic vehicle reallocation, and verified local fleet permits.',
        highlight: 'Guaranteed cab transit',
        icon: 'ShieldCheck',
      },
      {
        title: 'Dedicated Ground Concierge',
        desc: '24/7 Srinagar airport meet-and-greet escort and crisis liaison for both FIT and group departures.',
        highlight: 'Personal valley escort',
        icon: 'Users2',
      },
    ],
  };

  const authenticity = {
    badgeText: content?.authenticity?.content?.badge_text || 'The Curators Standard',
    title: content?.authenticity?.title || 'Impeccable Craftsmanship',
    subtitle:
      content?.authenticity?.subtitle ||
      "We don't just plan travel; we engineer operating certainty across the Himalayas. Every estate, chauffeur, and pass is audited for luxury and safety.",
    features: content?.authenticity?.content?.features || [
      {
        icon: 'Globe',
        title: 'Native Guardians',
        description: 'Born-and-bred valley curators offering direct access to heritage estates and mountain permits.',
        badge: 'Elite Access',
      },
      {
        icon: 'Crown',
        title: 'Bespoke Luxury',
        description: 'From cedarwood Nigeen houseboats to alpine chalets, every property is audited for heated comfort.',
        badge: 'Signature',
      },
      {
        icon: 'Zap',
        title: 'Instant Protocol',
        description: 'Real-time dispatch synchronization and 24/7 concierge liaison from SXR arrival through departure.',
        badge: 'Priority',
      },
      {
        icon: 'Shield',
        title: 'Kashmir Flex Shield',
        description: 'Protected itinerary adjustments and verified escrow settlement on every winter or high-pass transit.',
        badge: 'Audited',
      },
    ],
  };

  const testimonialsSection = {
    badgeText: content?.testimonialsSection?.content?.badge_text || 'Client & Partner Voices',
    title: content?.testimonialsSection?.title || 'Curated Chronicles',
    subtitle:
      content?.testimonialsSection?.subtitle ||
      'Reflections from private guests, families, and verified partner agencies traveling across Jammu & Kashmir.',
  };

  const faqsSection = {
    badgeText: content?.faqsSection?.content?.badge_text || 'Knowledge Base',
    title: content?.faqsSection?.title || 'Frequently Asked Questions',
    subtitle:
      content?.faqsSection?.subtitle ||
      'Clear answers on valley permits, weather advisories, connectivity, and B2B agency onboarding.',
  };

  const closingCta = {
    title: content?.closingCta?.title || 'Ready to Experience Paradise?',
    subtitle:
      content?.closingCta?.subtitle ||
      'Speak with a Senior Kashmir Destination Specialist or request a bespoke itinerary within 30 minutes.',
    responseTimeText: content?.closingCta?.content?.response_time_text || 'Average response time: 24 minutes',
    directPhone: content?.closingCta?.content?.direct_phone || '+91 91037 98448',
    buttonText: content?.closingCta?.content?.button_text || 'Request Private Consultation',
    points: content?.closingCta?.content?.points || [
      'Contracted direct ground net rates',
      'Complimentary airport concierge meet & greet',
      '100% weather & disruption flexible cancellation',
    ],
  };

  const navbar = {
    brandName: content?.navbar?.content?.brand_name || 'The Kashmir Curators',
    phone: content?.navbar?.content?.phone || '+91 91037 98448',
    emergencyBadge: content?.navbar?.content?.emergency_badge || 'Valley Weather: Open & Safe',
    ctaText: content?.navbar?.content?.cta_text || 'Plan My Trip',
    links: content?.navbar?.content?.links || [
      { label: 'Packages', path: '/packages' },
      { label: 'Hotels', path: '/hotels' },
      { label: 'Cabs', path: '/cabs' },
      { label: 'Planner', path: '/planner' },
      { label: 'About', path: '/about' },
    ],
  };

  const footer = {
    description:
      content?.footer?.content?.description ||
      'The premier registry for high-fidelity travel experiences and B2B ground execution across the Kashmir valley since 2012.',
    address: content?.footer?.content?.address || 'Watergam, Rafiabad, Sopore, 193303',
    phone: content?.footer?.content?.phone || '+91 91037 98448',
    email: content?.footer?.content?.email || 'Zahidreyaz44123@gmail.com',
    copyright: content?.footer?.content?.copyright || `© ${new Date().getFullYear()} The Kashmir Curators`,
    registrationText:
      content?.footer?.content?.registration_text ||
      'Registered with Department of Tourism, Government of Jammu & Kashmir',
  };

  const socialMedia = {
    facebook: content?.socialMedia?.content?.facebook || 'https://facebook.com/kashmircurators',
    instagram: content?.socialMedia?.content?.instagram || 'https://instagram.com/kashmircurators',
    twitter: content?.socialMedia?.content?.twitter || 'https://twitter.com/kashmircurators',
    youtube: content?.socialMedia?.content?.youtube || 'https://youtube.com/@kashmircurators',
  };

  const seo = {
    siteName: content?.seo?.content?.site_name || 'The Kashmir Curators',
    defaultTitle:
      content?.seo?.content?.default_title ||
      'Luxury Kashmir Tour Packages, B2B Travel Partner DMC & Custom Itineraries',
    defaultDescription:
      content?.seo?.content?.default_description ||
      'Book bespoke luxury travel experiences in Kashmir or partner as a verified travel agent. Direct B2B net rates, Dal Lake houseboats, ski chalets, and 24/7 ground execution.',
    defaultKeywords:
      content?.seo?.content?.default_keywords ||
      'kashmir tour packages, kashmir b2b dmc, travel agent net rates kashmir, gulmarg luxury resort, srinagar houseboats, pahalgam vacation planner, kashmir curators',
    ogImage: content?.seo?.image_url || 'https://images.unsplash.com/photo-1597074866923-dc0589150358?w=1200',
    canonicalBase: content?.seo?.content?.canonical_base || 'https://kashmir-curators.vercel.app',
  };

  const pageSectionsOrder: PageSectionConfig[] =
    content?.pageSectionsOrder?.content?.sections || DEFAULT_PAGE_SECTIONS;

  const activities: ActivityItem[] = content?.activities?.content?.items || [];
  const coupons: CouponItem[] = content?.coupons?.content?.items || [];

  return {
    content,
    hero,
    ticker,
    destinations,
    featuredPackagesSection,
    b2bSection,
    authenticity,
    testimonialsSection,
    faqsSection,
    closingCta,
    navbar,
    footer,
    socialMedia,
    seo,
    pageSectionsOrder,
    activities,
    coupons,
  };
}
