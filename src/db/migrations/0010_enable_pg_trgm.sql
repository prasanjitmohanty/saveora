-- Custom SQL migration file, put your code below! --
-- Trigram matching for partial and misspelt Product search (gin_trgm_ops indexes, word similarity).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
