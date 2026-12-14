-- O destaque deixa de ser automático no primeiro parágrafo: marca com "> " o que já estava em destaque.
UPDATE "pagina"
SET "conteudo" = '> ' || ltrim("conteudo", E' \t\r\n')
WHERE btrim("conteudo", E' \t\r\n') <> ''
  AND ltrim("conteudo", E' \t\r\n') !~ '^(## |[-*] |> )';
