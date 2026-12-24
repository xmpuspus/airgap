import {execFileSync} from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {scaffold} from '../src/scaffold';

describe('packaged template', () => {
  test('copies only version-controlled template sources', async () => {
    const repositoryRoot = path.resolve(__dirname, '../../..');
    const sentinel = path.join(repositoryRoot, 'scripts', '.airgap-untracked-template-sentinel');
    const templateRoot = path.join(repositoryRoot, 'packages', 'create-airgap-bot', 'template');

    await fsp.writeFile(sentinel, 'local-only fixture\n');
    try {
      execFileSync(
        process.execPath,
        [path.join(__dirname, '..', 'scripts', 'build-template.mjs')],
        {
          cwd: repositoryRoot,
        },
      );
      await expect(
        fsp.access(path.join(templateRoot, 'scripts', path.basename(sentinel))),
      ).rejects.toThrow();
      await expect(
        fsp.access(path.join(templateRoot, 'android', 'local.properties')),
      ).rejects.toThrow();
      await expect(
        fsp.access(path.join(templateRoot, 'ios', '.xcode.env.local')),
      ).rejects.toThrow();
      await expect(
        fsp.access(path.join(templateRoot, 'ios', 'Airgap', 'Airgap.entitlements')),
      ).resolves.toBeUndefined();
      await expect(
        fsp.access(path.join(templateRoot, 'ios', 'Airgap', 'AirgapSimulator.entitlements')),
      ).resolves.toBeUndefined();
      for (const relativePath of [
        'validation/provider-scenarios.json',
        'ios/Airgap/ProviderHarness.swift',
        'android/app/src/main/java/com/airgap/inference/ProviderHarness.kt',
        'scripts/run-provider-scenario.mjs',
        'scripts/provider-device-preflight.mjs',
        'scripts/validate-provider-evidence.mjs',
        'docs/provider-validation.md',
        'DEPLOYMENT.md',
      ]) {
        await expect(fsp.access(path.join(templateRoot, relativePath))).resolves.toBeUndefined();
      }
      for (const relativePath of [
        'scripts/measure-search.mjs',
        'validation/search-questions.json',
        'validation/reworded-answers.json',
      ]) {
        await expect(fsp.access(path.join(templateRoot, relativePath))).rejects.toThrow();
      }
      // The new app does not have the folders of our own packages, so npm cannot link them.
      const lock = JSON.parse(
        await fsp.readFile(path.join(templateRoot, 'package-lock.json'), 'utf8'),
      ) as {packages: Record<string, {link?: boolean}>};
      const own = Object.keys(lock.packages).filter(
        key => lock.packages[key].link || key.startsWith('packages/'),
      );
      expect(own).toEqual([]);
    } finally {
      await fsp.rm(sentinel, {force: true});
    }
  });

  test('the published package holds each template file', async () => {
    const packageRoot = path.resolve(__dirname, '..');
    const [{files}] = JSON.parse(
      execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
        cwd: packageRoot,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      }),
    ) as [{files: Array<{path: string}>}];
    const packed = new Set(files.map(file => file.path));
    const template = path.join(packageRoot, 'template');
    const missing = (await fsp.readdir(template, {recursive: true, withFileTypes: true}))
      .filter(entry => entry.isFile() && entry.name !== '.gitignore')
      .map(entry => path.relative(packageRoot, path.join(entry.parentPath, entry.name)))
      .filter(file => !packed.has(file));
    // npm reads the ignore files inside the template too. An Android build stops
    // without its debug signing key.
    expect(missing).toEqual([]);
  });

  test('scaffolds with network access disabled', async () => {
    const targetRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'airgap-packed-test-'));
    const targetDir = path.join(targetRoot, 'field-help');
    const originalFetch = global.fetch;
    global.fetch = jest.fn(() => {
      throw new Error('network called');
    }) as typeof fetch;

    try {
      await scaffold({
        botName: 'field-help',
        template: 'water-utility',
        targetDir,
      });
      expect(global.fetch).not.toHaveBeenCalled();
      const config = JSON.parse(
        await fsp.readFile(path.join(targetDir, 'airgap.config.json'), 'utf8'),
      ) as {brand: {name: string}};
      expect(config.brand.name).toBe('AquaFlow Water');
      await expect(
        fsp.access(path.join(targetDir, 'src', 'knowledge', 'index.ts')),
      ).resolves.toBeUndefined();
      await expect(
        fsp.access(path.join(targetDir, 'src', 'knowledge', 'plans.json')),
      ).rejects.toThrow();
      const manifest = await fsp.readFile(
        path.join(targetDir, 'src', 'knowledge', 'manifest.ts'),
        'utf8',
      );
      expect(manifest).toContain("import services from './services.json';");
      expect(manifest).not.toContain("'./plans.json'");
      const readme = await fsp.readFile(path.join(targetDir, 'README.md'), 'utf8');
      expect(readme).toContain('# field-help');
      expect(readme).toContain('`water-utility` template');
      expect(readme).not.toContain('{{');
      await expect(
        fsp.access(path.join(targetDir, '__tests__', 'app.test.ts')),
      ).resolves.toBeUndefined();

      const guide = await fsp.readFile(path.join(targetDir, 'AGENTS.md'), 'utf8');
      expect(guide).toContain('offline customer support app');

      const ignored = await fsp.readFile(path.join(targetDir, '.gitignore'), 'utf8');
      expect(ignored).toContain('node_modules/');
      expect(ignored).toContain('*.gguf');

      // The native code must use the new names, or Android does not compile and
      // iOS starts a component that JavaScript never registered.
      const {name: component} = JSON.parse(
        await fsp.readFile(path.join(targetDir, 'app.json'), 'utf8'),
      ) as {name: string};
      const native = await fsp.readdir(targetDir, {withFileTypes: true, recursive: true});
      const started: string[] = [];
      for (const entry of native) {
        const file = path.join(entry.parentPath, entry.name);
        if (!entry.isFile() || !/\.(?:kt|java|xml|gradle|swift|mjs|js|yaml)$/.test(entry.name)) {
          continue;
        }
        const text = await fsp.readFile(file, 'utf8');
        expect([path.relative(targetDir, file), /\bcom\.airgap\b/.test(text)]).toEqual([
          path.relative(targetDir, file),
          false,
        ]);
        for (const [, name] of text.matchAll(
          /(?:withModuleName: |getMainComponentName\(\): String = )"([^"]+)"/g,
        )) {
          started.push(name);
        }
        const [, declared] = /^package (com\.[\w.]+)/m.exec(text) ?? [];
        if (declared && /\.kt$/.test(entry.name)) {
          expect(entry.parentPath.endsWith(declared.replaceAll('.', path.sep))).toBe(true);
        }
      }
      expect(started).toEqual([component, component]);

      // Each command in the new app points at a file that the app has.
      const {scripts} = JSON.parse(
        await fsp.readFile(path.join(targetDir, 'package.json'), 'utf8'),
      ) as {scripts: Record<string, string>};
      for (const [name, command] of Object.entries(scripts)) {
        for (const [file] of command.matchAll(/(?:scripts|web|server|__tests__)\/[\w./-]+/g)) {
          const present = await fsp.access(path.join(targetDir, file)).then(
            () => true,
            () => false,
          );
          expect([name, file, present]).toEqual([name, file, true]);
        }
      }
      await expect(fsp.access(path.join(targetDir, 'android', 'app', '.cxx'))).rejects.toThrow();
      await expect(fsp.access(path.join(targetDir, 'android', 'app', 'build'))).rejects.toThrow();
    } finally {
      global.fetch = originalFetch;
      await fsp.rm(targetRoot, {recursive: true, force: true});
    }
  });
});
