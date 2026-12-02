// Bun 1.4 exposes node:test mock.module as a throwing placeholder.
// Adapt the upstream suite's node-shaped API to Bun's real module mock API.
import { mock as nodeMock } from 'node:test';
import { mock as bunMock } from 'bun:test';
(nodeMock as any).module = (specifier: string, options: {namedExports?: Record<string,unknown>;defaultExport?: unknown}) => bunMock.module(specifier, () => ({...options.namedExports, ...(options.defaultExport === undefined ? {} : {default: options.defaultExport})}));
