/// <reference types="vite/client" />

// The VITE_* settings (ui/.env). No imports here: they would turn off this augmentation.
interface ImportMetaEnv {
  readonly VITE_GATEWAY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
