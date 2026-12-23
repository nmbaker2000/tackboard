// Starts a new widget in custom/: `npm run new:widget -- countdowns "Countdowns"`.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WIDGET_ID } from '../shared/overview.ts';

const root = resolve(import.meta.dirname, '..');

const pascal = (id: string) => id.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');

/** The files of a new widget, by name. */
export function widgetFiles(id: string, title: string): Record<string, string> {
  const component = `${pascal(id)}Widget`;
  return {
    'feature.tsx': `import { defineFeature } from '../../web/src/kit.ts';
import { ${component} } from './${component}.tsx';

export default defineFeature({
  id: '${id}', // same as the folder
  widgets: [
    {
      id: '${id}', // saved in the Overview layout, so never rename it
      title: ${JSON.stringify(title)},
      description: 'What it shows, in a few words',
      size: 'single', // or 'wide' or 'tall': the size it gets when it's added
      component: ${component},
    },
  ],
});
`,
    [`${component}.tsx`]: `import { useShell, WidgetHeader, type WidgetProps } from '../../web/src/kit.ts';

export function ${component}({ shape }: WidgetProps) {
  const { now } = useShell(); // ticks every second
  return (
    <>
      <WidgetHeader title=${/["{}<>\\&]/.test(title) ? `{${JSON.stringify(title)}}` : `"${title}"`} />
      <div className="widget-body">
        <p>It’s {now.toLocaleTimeString()}, and this widget is {shape}.</p>
      </div>
    </>
  );
}
`,
  };
}

/** Why this id can't be used, or null if it can. */
export function idProblem(id: string | undefined, exists: (path: string) => boolean): string | null {
  if (!id) return 'Give the widget an id: npm run new:widget -- countdowns "Countdowns"';
  if (!WIDGET_ID.test(id) || !/^[a-z]/.test(id)) return `"${id}" can't be an id. Use lower case letters, digits and dashes, starting with a letter.`;
  if (exists(join('custom', id))) return `custom/${id} is already there.`;
  if (exists(join('web/src/features', id)) || exists(join('server', id))) return `"${id}" is the name of a built-in feature. Pick another.`;
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [id, ...words] = process.argv.slice(2);
  const problem = idProblem(id, (path) => existsSync(join(root, path)));
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  const title = words.join(' ') || id.split('-').map(pascal).join(' ');
  const dir = join(root, 'custom', id);
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(widgetFiles(id, title))) {
    writeFileSync(join(dir, name), text);
    console.log(`custom/${id}/${name}`);
  }
  console.log('\nRun `npm run dev` to see it. It is on the Overview if there was a free spot; otherwise tap +, then Edit Widgets.');
}
