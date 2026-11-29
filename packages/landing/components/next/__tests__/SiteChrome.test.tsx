import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'fs';
import { join } from 'path';
import { SiteNav, sections } from '../SiteChrome';

describe('SiteNav', () => {
  it('links to every section of the homepage, in the order the page shows them', () => {
    const html = renderToStaticMarkup(<SiteNav />);
    const linked = [...html.matchAll(/class="nav__link" href="#([\w-]+)"/g)].map((m) => m[1]);
    expect(linked).toEqual(['workflow', 'engine', 'uses', 'themes', 'start', 'roadmap']);
    expect(linked).toEqual(sections.map((section) => section.id));
  });

  it('links only to sections that exist', () => {
    const dir = join(__dirname, '..');
    const source = ['ThreeForms', 'Execution', 'Uses', 'Themes', 'QuickStart', 'RoadmapRows']
      .map((name) => readFileSync(join(dir, `${name}.tsx`), 'utf8'))
      .join('\n');
    for (const section of sections) expect(source).toContain(`id="${section.id}"`);
  });

  it('links to its own sections on the homepage', () => {
    const html = renderToStaticMarkup(<SiteNav />);
    expect(html).toContain('href="#workflow"');
    expect(html).not.toContain('aria-current');
  });

  it('marks the demo link on the demo page and leads back to the homepage', () => {
    const html = renderToStaticMarkup(<SiteNav onDemo />);
    expect(html).toContain('href="/#workflow"');
    expect(html).toMatch(/href="\/demo\/" aria-current="page"/);
  });

  it('leads back to the homepage from any other page without marking a link', () => {
    const html = renderToStaticMarkup(<SiteNav offHome />);
    expect(html).toContain('href="/#workflow"');
    expect(html).not.toContain('aria-current');
  });
});

describe('the theme toggle in the header', () => {
  it('is a labelled button with both icons in the markup, so the server HTML fits either scheme', () => {
    const html = renderToStaticMarkup(<SiteNav />);
    expect(html).toContain('aria-label="Switch between the light and the dark theme"');
    expect(html).toContain('cf-theme__moon');
    expect(html).toContain('cf-theme__sun');
  });

  it('renders both wordmarks for CSS to choose from', () => {
    const html = renderToStaticMarkup(<SiteNav />);
    expect(html).toContain('crystalflow-logo-blue-light.svg');
    expect(html).toContain('crystalflow-logo-blue-dark.svg');
  });
});
