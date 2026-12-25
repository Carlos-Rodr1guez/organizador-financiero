import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// Las páginas se cargan con `lazy()` y leen de IndexedDB: con la suite completa
// en paralelo, el segundo por defecto de `findBy…` se queda corto.
configure({ asyncUtilTimeout: 5000 });
