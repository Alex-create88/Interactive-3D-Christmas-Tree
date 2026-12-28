/**
 * Customizable opening title & initial scene URL params.
 * Override on the fly via URL query params:
 * e.g. ?title=Alex&sub=MERRY+CHRISTMAS&hue=0.4&mode=galaxy
 */
export const OPENING_TITLE_CONFIG = {
  main: 'Alex',
  sub: 'MERRY CHRISTMAS · MMXXVI',
};

export const POSTER_COPY_CONFIG = {
  headline: 'Merry Christmas',
  blessing: '愿你岁岁平安 · 万事胜意',
};

export function resolveOpeningTitle(): { main: string; sub: string } {
  const params = new URLSearchParams(window.location.search);
  const customMain = params.get('title')?.trim();
  const customSub = params.get('sub')?.trim();

  return {
    main: customMain !== undefined && customMain.length > 0 ? customMain : OPENING_TITLE_CONFIG.main,
    sub: customSub !== undefined ? customSub : OPENING_TITLE_CONFIG.sub,
  };
}

export function resolvePosterCopy(): { headline: string; dedication: string; blessing: string } {
  const params = new URLSearchParams(window.location.search);
  const headline = params.get('headline')?.trim() || POSTER_COPY_CONFIG.headline;
  const { main } = resolveOpeningTitle();
  const blessingParam = params.get('blessing')?.trim();
  const blessing =
    blessingParam !== undefined && blessingParam.length > 0 ? blessingParam : POSTER_COPY_CONFIG.blessing;

  return {
    headline,
    dedication: main ? `FOR · ${main.toUpperCase()}` : '',
    blessing,
  };
}

export function resolveInitialSceneParams(): { hue: number; galaxy: boolean; poster: boolean } {
  const params = new URLSearchParams(window.location.search);
  const rawHue = params.get('hue');
  let hue = 0;
  if (rawHue !== null) {
    const parsed = Number.parseFloat(rawHue);
    if (Number.isFinite(parsed)) {
      hue = Math.max(-Math.PI, Math.min(Math.PI, parsed));
    }
  }
  const mode = params.get('mode')?.toLowerCase();
  const galaxy = mode === 'galaxy';
  const poster = params.get('poster') === '1' || mode === 'poster';
  return { hue, galaxy, poster };
}
