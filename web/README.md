# Interface — Central de Notas Camurça

Frontend independente em React + Vite. Ele fica na pasta `web/` para não alterar o Worker que está na raiz do repositório.

## Requisitos
- Node.js instalado
- npm disponível no CMD

## Instalar e iniciar
Abra o CMD dentro da pasta `web`:

```cmd
npm install
npm run dev
```

Abra o endereço local mostrado pelo Vite (normalmente `http://localhost:5173`).

## Gerar build de produção

```cmd
npm run build
```

Os arquivos finais serão gerados em `web/dist/`.

## Importante nesta versão
- Os registros são fictícios e servem somente para validar o visual.
- Nenhuma chamada à NFEmail é realizada.
- Nenhum dado é gravado no D1 ou R2.
- Não inserir `ADMIN_TOKEN`, chave NFEmail ou CNPJ secreto em variáveis `VITE_*`.
- A integração será feita posteriormente por endpoints autenticados no Cloudflare Worker.
- A navegação já considera cinco lojas, mas somente a Loja 1 está configurada no Worker atual.
