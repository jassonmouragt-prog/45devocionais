-- ============================================================
-- Plataforma "45 Devocionais em Áudio" — esquema do banco
-- Banco: Neon Postgres
-- Como aplicar: cole este arquivo inteiro no SQL Editor do Neon
-- (https://console.neon.tech → seu projeto → SQL Editor → Run)
-- É seguro rodar mais de uma vez: todas as tabelas usam
-- CREATE TABLE IF NOT EXISTS e os índices usam IF NOT EXISTS.
-- ============================================================

-- Compradoras liberadas para acessar a plataforma.
-- phone: só dígitos, 10 ou 11 (DDD + número, com ou sem o 9).
--   Ex.: 11987654321 ou 1133334444 (sem +, sem espaços, sem traços).
-- paused: quando true, a compradora não consegue entrar (acesso pausado).
-- released_at: quando o acesso foi liberado (ou re-liberado) pelo admin.
CREATE TABLE IF NOT EXISTS buyers (
  phone      TEXT PRIMARY KEY,
  name       TEXT,
  paused     BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  released_at TIMESTAMPTZ
);

-- Progresso: um registro por dia concluído por compradora.
-- A regra de desbloqueio (só o próximo dia, em ordem) é aplicada
-- pela API (api/complete.js); aqui a chave primária composta impede
-- duplicar o mesmo dia para a mesma compradora.
CREATE TABLE IF NOT EXISTS progress (
  buyer_phone  TEXT REFERENCES buyers(phone) ON DELETE CASCADE,
  day          INT CHECK (day BETWEEN 1 AND 45),
  completed_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (buyer_phone, day)
);

-- Sessões de login (compradoras e admin).
-- Guardamos SÓ o hash SHA-256 do token, nunca o token em texto.
-- buyer_phone NULL + is_admin true = sessão do administrador.
-- Quando uma compradora é pausada, suas sessões são apagadas
-- (api/admin/buyers/action.js) para ela perder o acesso na hora.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  buyer_phone TEXT NULL REFERENCES buyers(phone) ON DELETE CASCADE,
  is_admin    BOOLEAN DEFAULT false,
  expires_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT now()
);

-- Tentativas de login (compradoras e admin), para bloquear
-- força bruta: 5 falhas em 15 minutos = bloqueio temporário (429).
CREATE TABLE IF NOT EXISTS login_attempts (
  id           SERIAL PRIMARY KEY,
  identifier   TEXT,
  success      BOOLEAN,
  ip           TEXT,
  attempted_at TIMESTAMPTZ DEFAULT now()
);

-- Índices de apoio às consultas mais frequentes.
CREATE INDEX IF NOT EXISTS idx_progress_buyer ON progress (buyer_phone);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);
