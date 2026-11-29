import { createTheme, customThemeVariables } from '@crystalflow/react';
import { looks, paperColors } from '../looks';

describe('the looks of the themes section', () => {
  it("offers the two built-in themes, a theme of the page's own and a look with its own nodes", () => {
    expect(looks.map((look) => [look.id, look.theme, look.ownNodes])).toEqual([
      ['light', 'light', false],
      ['dark', 'dark', false],
      ['theme', 'light', false],
      ['nodes', 'light', true],
    ]);
  });

  it("gives only the page's own theme colours of its own", () => {
    expect(looks.filter((look) => look.colors).map((look) => look.id)).toEqual(['theme']);
  });

  it('sets only colours the builder draws, so every one of them changes the screen', () => {
    const set = Object.values(paperColors).flatMap((group) => Object.keys(group ?? {}));
    const drawn = Object.keys(customThemeVariables(createTheme('light', paperColors)));
    expect(drawn.length).toBeGreaterThanOrEqual(set.length);
    expect(drawn).toEqual(
      expect.arrayContaining([
        '--color-bg-primary',
        '--color-text-primary',
        '--color-primary-500',
        '--xy-background-color',
        '--crystalflow-custom-node-border',
        '--crystalflow-custom-edge',
      ])
    );
  });

  it('shows each look as the prop a reader would write', () => {
    for (const look of looks) expect(look.code).toMatch(/^<WorkflowBuilder \w+=.+ \/>$/);
    expect(looks[2].code).toContain('createTheme');
    expect(looks[3].code).toContain('renderNodeContent');
  });
});
