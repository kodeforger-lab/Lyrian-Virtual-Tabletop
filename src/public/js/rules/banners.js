// Built-in table banners, shared by the server (which ids a GM may save) and every page that draws one (v0.5.23).
// A banner a game stores is {kind:'preset', preset:<id>}. Two families share that one field:
//  - the eight colour banners (drawn as gradients, kept with their ids so tables that already have one do not change);
//  - five illustrated banners. Their pictures are files of this site under /art/banners/, never fetched from anywhere else.
// The art is original fan-made placeholder art supplied by the project owner. It is not Angel's Sword studio artwork.
export const COLOR_BANNERS = ['marsh', 'cavern', 'coast', 'ice', 'ruins', 'forest', 'desert', 'night'];

// x, y: where the picture is held when it is cropped (per cent), so the 16:4 strip and the 16:9 listing both keep the subject.
export const ART_BANNERS = [
  { id: 'mirane-steamwatch', name: 'Mirane Steamwatch', mood: 'Alpine expedition', x: 50, y: 12 },
  { id: 'stonane-ridgewatch', name: 'Stonane Ridgewatch', mood: 'Frontier adventure', x: 50, y: 10 },
  { id: 'maple-hill-ruins', name: 'Maple Hill Ruins', mood: 'Ancient mystery', x: 50, y: 40 },
  { id: 'swallowfield-harvest', name: 'Swallowfield Harvest', mood: 'Cozy campaign', x: 50, y: 50 },
  { id: 'mothergreen-night-departure', name: 'Mothergreen Night Departure', mood: 'Airship voyage', x: 50, y: 38 },
];
export const artBanner = (id) => ART_BANNERS.find((b) => b.id === id) || null;
export const artBannerUrl = (id) => `/art/banners/${id}.webp`;
export const artBannerThumb = (id) => `/art/banners/thumb/${id}.webp`;
export const PRESET_BANNER_IDS = [...COLOR_BANNERS, ...ART_BANNERS.map((b) => b.id)];

// Bundled pictures for the home page's slots (v0.5.23). A slot shows its bundled picture only while staff have published nothing in
// it and have not cleared it on purpose. Decorative: they carry no words and no alt text; the headings over them are HTML.
export const SLOT_FALLBACKS = {
  'home-hero': { url: '/art/home/hero-guest.webp', x: 100, y: 50 },
  'home-hero-in': { url: '/art/home/hero-signed-in.webp', x: 100, y: 50 },
  'home-a': { url: '/art/home/feature-a.webp', x: 50, y: 50 },
  'home-b': { url: '/art/home/feature-b.webp', x: 50, y: 50 },
  'home-c': { url: '/art/home/feature-c.webp', x: 50, y: 50 },
};
