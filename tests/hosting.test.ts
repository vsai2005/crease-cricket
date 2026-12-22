import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface AzureConfig {
  globalHeaders: Record<string, string>;
  routes: Array<{ route: string; headers: Record<string, string> }>;
}
const azureText = readFileSync('public/staticwebapp.config.json', 'utf8');
const azure = JSON.parse(azureText) as AzureConfig;

/** The header blocks of render.yaml: path, name, value. */
const render = [...readFileSync('render.yaml', 'utf8').matchAll(/- path: (\S+)\s+name: (\S+)\s+value: (.+)/g)]
  .map(([, path, name, value]) => ({ path: path!, name: name!, value: value!.trim() }));

describe('hosting rules', () => {
  // Azure and Render both build the site from main. A rule added to one only would make them behave differently.
  it('gives Azure every header rule that Render has', () => {
    expect(render.length).toBeGreaterThan(3);
    for (const { path, name, value } of render) {
      if (name === 'Content-Type') continue; // Azure sets file types under mimeTypes.
      const headers = path === '/*' ? azure.globalHeaders : azure.routes.find(({ route }) => route === path)?.headers;
      expect(headers?.[name], `${path} ${name}`).toBe(value);
    }
  });

  it('stays under the 20 KB limit Azure sets for the file', () => {
    expect(azureText.length).toBeLessThan(20_000);
  });
});
