import { describe, it, expect } from 'vitest';
import { DependencyAnalyzer } from '../../../src/workspace/DependencyAnalyzer';

describe('DependencyAnalyzer', () => {
  describe('analyzePackageJson', () => {
    it('should extract framework and dependency details from package.json', () => {
      const pkgContent = JSON.stringify({
        dependencies: {
          react: '^18.0.0',
          next: '^14.0.0',
          express: '^4.18.0',
        },
        devDependencies: {
          vitest: '^1.0.0',
          vite: '^5.0.0',
        },
      });

      const info = DependencyAnalyzer.analyzePackageJson(pkgContent);

      expect(info.production).toContain('react');
      expect(info.production).toContain('next');
      expect(info.production).toContain('express');
      expect(info.development).toContain('vitest');
      expect(info.development).toContain('vite');

      expect(info.frameworks).toContain('React');
      expect(info.frameworks).toContain('Next.js');
      expect(info.frameworks).toContain('Express');

      expect(info.testFrameworks).toContain('Vitest');
      expect(info.buildTools).toContain('Vite');
    });

    it('should degrade gracefully on invalid package.json', () => {
      const info = DependencyAnalyzer.analyzePackageJson('{invalid: json}');
      expect(info.production).toEqual([]);
      expect(info.frameworks).toEqual([]);
    });
  });

  describe('extractImports', () => {
    it('should extract relative JS/TS imports and resolve them', () => {
      const fileContent = `
        import { foo } from './foo';
        import bar from '../bar';
        const baz = require('./baz/index');
        import 'non-relative-package';
      `;

      const allWorkspaceFiles = new Set([
        'src/foo.ts',
        'bar.tsx',
        'src/baz/index.js',
      ]);

      const imports = DependencyAnalyzer.extractImports(
        'src/currentFile.ts',
        fileContent,
        allWorkspaceFiles
      );

      expect(imports).toContain('src/foo.ts');
      expect(imports).toContain('bar.tsx');
      expect(imports).toContain('src/baz/index.js');
      expect(imports.length).toBe(3);
    });

    it('should extract Python imports and resolve them', () => {
      const fileContent = `
        import os
        import math
        from utils.helper import help_func
        import sibling
      `;

      const allWorkspaceFiles = new Set([
        'src/utils/helper.py',
        'src/sibling.py',
      ]);

      const imports = DependencyAnalyzer.extractImports(
        'src/currentFile.py',
        fileContent,
        allWorkspaceFiles
      );

      expect(imports).toContain('src/utils/helper.py');
      expect(imports).toContain('src/sibling.py');
      expect(imports.length).toBe(2);
    });
  });
});
