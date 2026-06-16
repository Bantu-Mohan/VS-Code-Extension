import * as esbuild from 'esbuild';
import { argv } from 'process';

const watch = argv.includes('--watch');

/** @type {esbuild.BuildOptions} */
const buildOptions = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: [
    'vscode',
    'better-sqlite3', // native module — must stay external
  ],
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  minify: !watch,
  treeShaking: true,
  metafile: true,
  define: {
    'process.env.NODE_ENV': watch ? '"development"' : '"production"',
  },
  logLevel: 'info',
};

if (watch) {
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();
  console.log('[cortex] Watching for changes...');
} else {
  const result = await esbuild.build(buildOptions);
  if (result.metafile) {
    const text = await esbuild.analyzeMetafile(result.metafile, { verbose: false });
    console.log(text);
  }
  console.log('[cortex] Extension build complete.');
}
