export const SITE_URL = 'https://gridfinitylayouttool.com';

export const BRAND_PROFILE_URLS: readonly string[] = [
  'https://github.com/andymai/gridfinity-layout-tool',
  'https://www.youtube.com/@gridfinitylayouttool',
  'https://www.instagram.com/gridfinitylayouttool/',
  'https://www.threads.com/@gridfinitylayouttool',
];

export interface OrganizationPublisher {
  '@type': 'Organization';
  name: string;
  url: string;
  logo: string;
  sameAs: readonly string[];
}

export function organizationPublisher(): OrganizationPublisher {
  return {
    '@type': 'Organization',
    name: 'Gridfinity Layout Tool',
    url: SITE_URL,
    logo: `${SITE_URL}/icons/icon-512.png`,
    sameAs: BRAND_PROFILE_URLS,
  };
}
