import { describe, expect, it } from 'vitest';
import { idProblem, widgetFiles } from './new-widget.ts';

describe('npm run new:widget', () => {
  it('makes a feature and a component that match', () => {
    const files = widgetFiles('dog-walks', 'Dog "Walks"');
    expect(Object.keys(files)).toEqual(['feature.tsx', 'DogWalksWidget.tsx']);
    expect(files['feature.tsx']).toContain("import { DogWalksWidget } from './DogWalksWidget.tsx'");
    expect(files['DogWalksWidget.tsx']).toContain('title={"Dog \\"Walks\\""}');
  });

  it('turns down ids that would not work', () => {
    const exists = (path: string) => path.replaceAll('\\', '/') === 'web/src/features/meals';
    expect(idProblem('cats', exists)).toBeNull();
    expect(idProblem(undefined, exists)).toMatch('Give the widget an id');
    expect(idProblem('My Widget', exists)).toMatch("can't be an id");
    expect(idProblem('meals', exists)).toMatch('built-in');
  });
});
