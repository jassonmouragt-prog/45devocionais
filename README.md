# 45 Devocionais em Áudio — Plataforma

Plataforma de entrega dos 45 devocionais em áudio: cada compradora entra com o número de WhatsApp, ouve um devocional por dia e só desbloqueia o próximo dia depois de concluir o anterior.

**Tecnologias:** frontend estático em `public/` + rotas Node.js em `api/`, adaptadas ao runtime **Next.js da Vercel**, + banco **Neon Postgres**. Nenhum segredo fica no código: a conexão com o banco e o PIN do admin ficam somente nas variáveis de ambiente da Vercel.

---

## 1. O que é cada pasta e arquivo

| Pasta / arquivo | Para que serve |
|---|---|
| `public/` | O site que a compradora vê (páginas, estilos e `public/data/days.json` com os 45 dias). **Não edite por aqui — o frontend é construído à parte.** |
| `public/landing.html` | Página de vendas com o player do Dia 1 e botões para o checkout hospedado da Cakto. |
| Branch `audio-assets` | Preserva os 45 arquivos de áudio originais. As URLs `/audio/...` redirecionam para essa branch para manter o deploy leve. |
| `public/data/days.json` | Os dados dos 45 dias: tema, versículo, reflexão, oração, desafio e o nome do áudio. |
| `api/` | O "cérebro" da plataforma: handlers das rotas da API. |
| `api/login.js` | Login da compradora com o número de WhatsApp. |
| `api/progress.js` | Devolve os dias já concluídos da compradora logada. |
| `api/complete.js` | Marca um dia como concluído (só o próximo dia, em ordem). |
| `api/restart.js` | Apaga o progresso da compradora (recomeçar do Dia 1). |
| `api/admin/login.js` | Login do administrador com o PIN. |
| `api/admin/buyers.js` | Admin: listar compradoras e liberar/reativar uma compradora. |
| `api/admin/buyers/action.js` | Admin: pausar, despausar ou zerar o progresso de uma compradora. |
| `api/checkout/infinitepay.js` | Cria o link de pagamento da InfinitePay com o WhatsApp digitado na landing. |
| `api/webhook/infinitepay.js` | Confirma o pagamento na InfinitePay e libera o acesso automaticamente. |
| `lib/cakto-webhook.js` | Valida a assinatura HMAC da Cakto e libera o WhatsApp de compras aprovadas. |
| `lib/db.js` | Código compartilhado: conexão com o banco, leitura do token, hash de senha/token e validações. |
| `lib/infinitepay.js` | Helpers da InfinitePay: preço, telefone E.164, URL pública e chamadas HTTP. |
| `sql/schema.sql` | O desenho do banco de dados (tabelas). É só rodar uma vez no Neon. |
| `app/api/[...path]/route.js` | Adaptador das rotas existentes para o runtime Next.js da Vercel. |
| `package.json` | Dependências e scripts de build/execução. |
| `next.config.mjs` | Mantém a página inicial em `public/index.html`. |
| `.env.example` | Modelo das variáveis de ambiente (com valores falsos, só de exemplo). |
| `.gitignore` | Garante que o `.env` real e as pastas de build/dependências nunca vão para o GitHub. |

### As tabelas do banco

| Tabela | O que guarda |
|---|---|
| `buyers` | Compradoras liberadas: telefone (só dígitos), nome, se está pausada, quando foi liberada. |
| `progress` | Um registro por dia concluído de cada compradora (dia 1 a 45). |
| `sessions` | Sessões de login (compradoras: 30 dias; admin: 12h). Guarda só o hash do token, nunca o token em texto. |
| `login_attempts` | Tentativas de login, para bloquear quem errar 5 vezes em 15 minutos. |
| `orders` | Pedidos criados no checkout da InfinitePay (número, WhatsApp, valor, status e IDs do pagamento). |
| `access_releases` | Log de cada liberação automática: data, número, pedido e ID da transação. |

---

## 2. Criar o banco no Neon

1. Acesse [https://console.neon.tech](https://console.neon.tech) e crie uma conta (pode entrar com Google/GitHub) — o plano gratuito é suficiente.
2. Clique em **Create project** (Criar projeto). Dê um nome, por exemplo `devocionais-45`. Deixe a região e as outras opções como estão.
3. Assim que o projeto for criado, aparece a tela do **Dashboard** com a **Connection string** (string de conexão). Clique em copiar.
   - Ela é mais ou menos assim: `postgresql://usuario:senha@seu-host.neon.tech/nome-do-banco?sslmode=require`
   - **Guarde essa string num lugar seguro.** Ela é a senha do banco — não compartilhe e não cole no código.

## 3. Criar as tabelas (rodar o `schema.sql`)

1. Ainda no painel do Neon, no menu da esquerda, clique em **SQL Editor**.
2. Abra o arquivo `sql/schema.sql` desta pasta, copie **todo** o conteúdo e cole no editor.
3. Clique em **Run**. Deve aparecer a mensagem de sucesso.
4. Pronto: as tabelas (`buyers`, `progress`, `sessions`, `login_attempts`, `orders` e `access_releases`) foram criadas. Pode rodar o script de novo sem medo — ele só cria o que ainda não existe. **Se o banco já existia antes da integração com a InfinitePay, rode o `schema.sql` inteiro outra vez para criar as duas tabelas novas.**

## 4. Subir esta pasta para o GitHub e importar na Vercel

### Opção A — pelo GitHub (recomendado)

1. Crie um repositório novo no [GitHub](https://github.com/new) (pode ser privado), por exemplo `plataforma-45-devocionais`.
2. Suba esta pasta para ele (pelo site do GitHub: *uploading an existing file* — ou, se souber usar Git, `git init`, `git add .`, `git commit`, `git push`).
   - **Atenção:** nunca suba um arquivo `.env` com valores reais. Só o `.env.example` (que já vem com valores falsos) vai para o GitHub.
3. No painel da Vercel, clique em **Add New → Project → Import Git Repository**.
4. Selecione o repositório e a branch `main`.
5. Escolha o preset **Next.js**, mantenha o diretório de saída vazio e configure as variáveis do passo 5 antes de publicar.

### Opção B — desenvolvimento local

1. Instale o Node.js (versão 18 ou mais) em [https://nodejs.org](https://nodejs.org).
2. No terminal, dentro desta pasta, rode:
   ```bash
   npm install
   npm run dev
   ```
3. Configure um `.env.local` apenas para desenvolvimento. Esse arquivo é ignorado pelo Git.

## 5. Configurar as variáveis de ambiente na Vercel

1. Na configuração do projeto da Vercel, abra **Settings → Environment Variables**.
2. Crie estas variáveis com destino **Runtime** e ambiente **Production**:

   | Nome | Valor | Secreta? |
   |---|---|---|
   | `DATABASE_URL` | A string de conexão copiada do Neon no passo 2 (a que tem usuário, senha e host). | Sim |
   | `ADMIN_PIN` | Um PIN de 6 ou mais dígitos, só seu. Ex.: `482913` (não use `123456`). | Sim |
   | `INFINITEPAY_HANDLE` | Sua InfiniteTag sem o `$`. Ex.: `minha-loja`. | Não |
   | `INFINITEPAY_API_KEY` | Chave `inchk_...` criada nas configurações do Checkout da InfinitePay. Opcional, mas recomendada. | Sim |
   | `INFINITEPAY_WEBHOOK_SECRET` | Segredo longo e aleatório usado na URL do webhook. Gere com o comando abaixo. | Sim |
   | `PUBLIC_BASE_URL` | `https://45-devocionais.vercel.app` | Não |

   Para gerar o segredo do webhook, rode no terminal:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. Clique em **Save** em cada uma.
4. Depois de alterar variáveis, faça um novo deploy para aplicá-las.

> **Por que existe o `INFINITEPAY_WEBHOOK_SECRET`?** O webhook da InfinitePay não tem assinatura criptográfica. Então o endereço do webhook é criado pelo nosso servidor com esse segredo na URL (`?token=...`) e, além disso, cada aviso é confirmado no `payment_check` da InfinitePay antes de liberar qualquer acesso. Sem as duas coisas, o acesso não é liberado.

> ⚠️ **O `ADMIN_PIN` fica SÓ nas variáveis de ambiente da Vercel — nunca no código e nunca no GitHub.** Quem tiver o PIN entra na área do admin e libera/pausa compradoras. Se vazar, troque a variável e faça um novo deploy.

## 6. Fazer o deploy

- A Vercel importa o código da branch configurada no GitHub e executa o build Next.js.
- Ao final, o painel mostra o endereço público no formato `https://nome-do-projeto.vercel.app`.

## 7. Testar o fluxo completo

1. Abra o endereço do site no navegador.
2. **Área do admin:** no final do endereço, adicione `#jasson-99a0f012`. Isso abre a tela do administrador.
3. Digite o **ADMIN_PIN** que você configurou no passo 5 e entre.
4. Na área do admin, libere um número de WhatsApp: digite o número (com DDD, só números, ex.: `11987654321`) e o nome da compradora, e confirme.
5. Abra a plataforma normalmente (sem o `#jasson-...`) e entre com esse mesmo número de WhatsApp.
6. Você deve ver o **Dia 1 liberado** e os demais bloqueados. Ouça o áudio do Dia 1 e clique em **concluir**.
7. O **Dia 2 deve desbloquear** e o Dia 1 aparecer como concluído. ✔️ Se isso aconteceu, está tudo funcionando.
8. Se algo falhar, veja o que aparece na tela e confira:
   - As variáveis `DATABASE_URL` e `ADMIN_PIN` estão salvas em **Production**? (passo 5)
   - Você fez o **Redeploy** depois de salvar as variáveis?
   - O `schema.sql` foi rodado no Neon? (passo 3)
   - O número liberado no admin é exatamente o mesmo digitado no login? (só dígitos, com DDD)

## 8. Pagamento automático pela InfinitePay

1. No app ou na Conta Web da InfinitePay, habilite o **Checkout Integrado**.
2. Copie sua **InfiniteTag** (sem o `$`) para `INFINITEPAY_HANDLE`.
3. Opcionalmente, crie uma **API Key** (`inchk_...`) em **Configurações → Checkout** e salve em `INFINITEPAY_API_KEY`. Ela permite usar a opção de pagamento único; sem ela, o link continua funcionando, mas sem essa opção.
4. Configure `INFINITEPAY_WEBHOOK_SECRET` e `PUBLIC_BASE_URL`, salve e faça um novo deploy.
5. Rode o `schema.sql` no Neon para criar as tabelas `orders` e `access_releases`.
6. Abra `https://45-devocionais.vercel.app/landing.html`, digite um WhatsApp e clique em **Começar minha jornada**.
   - O servidor grava um pedido pendente em `orders`.
   - Cria o link na InfinitePay com `order_nsu`, `redirect_url` e `webhook_url`.
   - O navegador é levado ao checkout.
7. Depois do pagamento, a compradora volta para `https://45-devocionais.vercel.app/?pagamento=1`. A plataforma mostra o aviso “Recebemos seu pagamento” e ela entra com o mesmo WhatsApp informado na compra.
8. A InfinitePay chama o webhook. O sistema:
   - confere o segredo da URL;
   - confirma o pagamento no `/payment_check` (exige `paid: true`);
   - confere o valor de R$27;
   - cadastra ou reativa o WhatsApp em `buyers` (sem duplicar);
   - grava a liberação em `access_releases`;
   - marca o pedido como `paid` em `orders`.
9. Ela entra na plataforma só com o WhatsApp. Não é preciso liberar nada manualmente.

Para conferir as liberações automáticas:
```sql
SELECT released_at, phone, transaction_nsu, order_nsu, paid_amount_cents
FROM access_releases
ORDER BY released_at DESC;
```

Para conferir os pedidos criados:
```sql
SELECT order_nsu, phone, status, created_at, checkout_url
FROM orders
ORDER BY created_at DESC;
```

> **Teste real:** a InfinitePay não tem sandbox. Para validar de ponta a ponta, use um número seu, faça uma compra real e estorne pelo app da InfinitePay. O valor de venda fica em `lib/infinitepay.js` (`INFINITEPAY_PRICE_CENTS`). Nunca crie pedidos de teste direto no banco de produção.

---

## 8.1 Checkout Cakto e redirecionamento pós-compra

O checkout público é `https://pay.cakto.com.br/mxzpzoo_1454720` (R$26,00 + R$0,99 de taxa).

**Webhook:** `POST https://45-devocionais.vercel.app/api/webhook/cakto`, validado por HMAC-SHA256 (`X-Cakto-Timestamp` + `X-Cakto-Signature`) e pelo `secret` do corpo. Aceita apenas `purchase_approved`, `status: paid`, moeda `BRL` e valor de R$26,00 ou R$26,99 — qualquer outro valor é ignorado (inclusive o evento de teste de R$5).

**Redirecionar de volta para a plataforma:** no painel da Cakto, abra o produto e vá em **Upsell/Downsell → Página de obrigado e upsell**, ative a chave e cole na URL de pagamento aprovado:

```
https://45-devocionais.vercel.app/?pagamento=1
```

Sem essa configuração, a compradora fica na tela de agradecimento padrão da Cakto. O recurso *Redirect pós-pagamento* (`{{callback}}`) não é necessário aqui — ele exige liberação do Compliance e serve para identificar a compra, o que o webhook já faz.

**Chegada na plataforma:** com `?pagamento=1` (ou vindo de `pay.cakto.com.br`), a tela de login mostra “Recebemos seu pagamento”. Se o webhook ainda não tiver chegado, a própria página tenta entrar mais duas vezes (5s e 8s) antes de pedir que ela toque em Entrar novamente.

---

## 9. Tarefas do dia a dia

### Trocar o PIN do admin
1. Vercel → seu projeto → **Settings → Environment Variables** → edite `ADMIN_PIN` e salve.
2. Faça um novo deploy. O PIN antigo para de valer quando a nova versão entrar no ar.

### Liberar uma nova compradora
Área do admin (`#jasson-99a0f012`) → digite número + nome → confirmar. Ela já pode entrar com o número na hora.

### Pausar uma compradora
Área do admin → na lista, clique em **Pausar** ao lado do nome dela. Ela perde o acesso imediatamente (a sessão dela é apagada). Para liberar de novo, clique em **Despausar** (ou libere o número novamente).

### Zerar o progresso de uma compradora (ela recomeça do Dia 1)
Área do admin → clique em **Zerar progresso** ao lado do nome dela. O cadastro continua liberado; só os dias concluídos são apagados.

### Ver quantos dias cada compradora concluiu
A lista da área do admin mostra, para cada compradora, quantos dias ela já concluiu.

## 10. Segurança — leia com atenção

- **Nunca** coloque a senha do banco (`DATABASE_URL`) nem o `ADMIN_PIN` dentro de nenhum arquivo de código. Eles vivem só nas variáveis de ambiente da Vercel.
- **Nunca** suba um arquivo `.env` com valores reais para o GitHub. O `.gitignore` já bloqueia isso.
- O token de login de cada compradora fica guardado no banco só como hash (código embaralhado), nunca em texto.
- Depois de 5 tentativas erradas em 15 minutos, o login daquele número (ou do admin) é bloqueado temporariamente — é só aguardar.
- A sessão da compradora dura 30 dias; a do admin, 12 horas. Depois disso é preciso entrar de novo.
- `INFINITEPAY_API_KEY` e `INFINITEPAY_WEBHOOK_SECRET` também vivem **só** nas variáveis de ambiente. Nunca coloque esses valores no código, no navegador ou no GitHub.
- O preço do checkout (R$27 = 2700 centavos) é definido no servidor (`lib/infinitepay.js`). O navegador não consegue alterar o valor cobrado.
- O webhook só libera acesso depois de confirmar o pagamento no `/payment_check` da InfinitePay com `paid: true` e valor igual ao pedido. Requisições sem o segredo da URL são rejeitadas antes de qualquer consulta ao banco.
- O checkout limita a criação de pedidos por número de WhatsApp e por IP (15 minutos), para evitar abuso do endpoint que gera links de pagamento.
