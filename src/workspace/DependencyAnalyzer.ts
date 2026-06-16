import type { DependencyInfo, PackageJson } from '../types/workspace';
import * as path from 'path';

/**
 * DependencyAnalyzer detects frameworks, package dependencies,
 * and extracts code imports to build the import graph.
 */
export class DependencyAnalyzer {
  // Regex for TS/JS import / require statements
  private static readonly JS_IMPORT_REGEX =
    /(?:import\s+(?:[\w*{}\s,]+from\s+)?['"]([^'"]+)['"])|(?:require\s*\(\s*['"]([^'"]+)['"]\s*\))/g;

  // Regex for Python imports
  private static readonly PY_IMPORT_REGEX =
    /(?:^\s*import\s+([\w.]+))|(?:^\s*from\s+([\w.]+)\s+import)/gm;

  /**
   * Scans package.json dependency lists to classify frameworks, test runners, and build tools.
   */
  static analyzePackageJson(content: string): DependencyInfo {
    const info: DependencyInfo = {
      production: [],
      development: [],
      frameworks: [],
      testFrameworks: [],
      buildTools: [],
    };

    try {
      const pkg = JSON.parse(content) as PackageJson;
      const deps = Object.keys(pkg.dependencies || {});
      const devDeps = Object.keys(pkg.devDependencies || {});

      info.production = deps;
      info.development = devDeps;

      const allDeps = [...deps, ...devDeps];

      // Detect frameworks
      if (allDeps.includes('react')) info.frameworks.push('React');
      if (allDeps.includes('next')) info.frameworks.push('Next.js');
      if (allDeps.includes('vue')) info.frameworks.push('Vue');
      if (allDeps.includes('nuxt')) info.frameworks.push('Nuxt.js');
      if (allDeps.includes('svelte')) info.frameworks.push('Svelte');
      if (allDeps.includes('angular')) info.frameworks.push('Angular');
      if (allDeps.includes('express')) info.frameworks.push('Express');
      if (allDeps.includes('nest') || allDeps.includes('@nestjs/core')) info.frameworks.push('NestJS');

      // Detect test frameworks
      if (allDeps.includes('jest')) info.testFrameworks.push('Jest');
      if (allDeps.includes('vitest')) info.testFrameworks.push('Vitest');
      if (allDeps.includes('mocha')) info.testFrameworks.push('Mocha');
      if (allDeps.includes('cypress')) info.testFrameworks.push('Cypress');
      if (allDeps.includes('playwright') || allDeps.includes('@playwright/test')) {
        info.testFrameworks.push('Playwright');
      }

      // Detect build tools
      if (allDeps.includes('vite')) info.buildTools.push('Vite');
      if (allDeps.includes('webpack')) info.buildTools.push('Webpack');
      if (allDeps.includes('esbuild')) info.buildTools.push('esbuild');
      if (allDeps.includes('rollup')) info.buildTools.push('Rollup');
      if (allDeps.includes('gulp')) info.buildTools.push('Gulp');
    } catch {
      // Ignore invalid JSON parsing errors
    }

    return info;
  }

  /**
   * Parses imports in code files and resolves relative paths against known workspace files.
   */
  static extractImports(
    filePath: string,
    content: string,
    allWorkspaceFiles: Set<string>
  ): string[] {
    const imports: string[] = [];
    const ext = path.extname(filePath).toLowerCase();

    // Standardize slashes of file path for resolution checks
    const normalizedFilePath = filePath.replace(/\\/g, '/');

    if (['.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs'].includes(ext)) {
      this.JS_IMPORT_REGEX.lastIndex = 0;
      let match;
      while ((match = this.JS_IMPORT_REGEX.exec(content)) !== null) {
        const importPath = match[1] || match[2];
        if (importPath && importPath.startsWith('.')) {
          const resolved = this.resolveRelativeImport(normalizedFilePath, importPath, allWorkspaceFiles);
          if (resolved) {
            imports.push(resolved);
          }
        }
      }
    } else if (ext === '.py') {
      this.PY_IMPORT_REGEX.lastIndex = 0;
      let match;
      while ((match = this.PY_IMPORT_REGEX.exec(content)) !== null) {
        const importPath = match[1] || match[2];
        if (importPath) {
          const resolved = this.resolvePythonImport(normalizedFilePath, importPath, allWorkspaceFiles);
          if (resolved) {
            imports.push(resolved);
          }
        }
      }
    }

    return Array.from(new Set(imports));
  }

  private static resolveRelativeImport(
    currentFile: string,
    importPath: string,
    allWorkspaceFiles: Set<string>
  ): string | null {
    const currentDir = path.dirname(currentFile);
    const joined = path.join(currentDir, importPath);
    const normalized = joined.replace(/\\/g, '/');

    const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js'];
    for (const ext of extensions) {
      const check = normalized + ext;
      if (allWorkspaceFiles.has(check)) {
        return check;
      }
    }

    return null;
  }

  private static resolvePythonImport(
    currentFile: string,
    importPath: string,
    allWorkspaceFiles: Set<string>
  ): string | null {
    const parts = importPath.split('.');
    const currentDir = path.dirname(currentFile);

    const relPath = path.join(currentDir, ...parts) + '.py';
    const normalizedRel = relPath.replace(/\\/g, '/');
    if (allWorkspaceFiles.has(normalizedRel)) {
      return normalizedRel;
    }

    const absPath = parts.join('/') + '.py';
    if (allWorkspaceFiles.has(absPath)) {
      return absPath;
    }

    return null;
  }
}
