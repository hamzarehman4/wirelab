-- AI providers set up in the app (AI settings). A key is stored as it was typed, like one in .env:
-- it never goes back to the browser, only to its own provider (lib/ai/connections.js).

CREATE TABLE ai_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Provider id (lib/ai/providers.js), e.g. "openai".
  provider text NOT NULL CHECK (char_length(provider) <= 40),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  -- Only for providers whose address can be changed; '' uses the provider's own.
  base_url text NOT NULL DEFAULT '' CHECK (char_length(base_url) <= 300),
  api_key text NOT NULL DEFAULT '' CHECK (char_length(api_key) <= 500),
  -- ["model-a", "model-b"]: the models offered in the assistant.
  models jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
