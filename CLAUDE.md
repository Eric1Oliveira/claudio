# CLAUDIO — Instruções do Projeto

Projeto central do Claude Code em Electron + node:sqlite.

---

## SKILLS

### ⚡ LIBERADAS (Use quando precisar)

| Skill | O que faz | Tokens | Quando usar |
|-------|-----------|--------|-----------|
| **systematic-debugging** | Encontra a raiz de bugs antes de consertar | Médio | Quando algo não funciona e você não sabe por quê |
| **code-review** | Revisa código por bugs e simplificações | Alto | Depois de implementar algo importante/arriscado |
| **simplify** | Remove duplicação e abstrações desnecessárias | Médio | Depois de implementar ou refatorar |
| **security-review** | Verifica vulnerabilidades (auth, dados, APIs) | Alto | Antes de mexer com tokens, senhas, permissões |
| **verification-before-completion** | Roda testes e verifica se funciona de verdade | Médio | Antes de dizer que terminou |
| **requesting-code-review** | Pede revisão independente + comentários inline | Alto | Pra PRs importantes antes de mergear |
| **test-driven-development** | Escreve testes antes de código | Médio | Pra funcionalidades novas ou fixes críticos |

---

### 🚫 BLOQUEADAS (Não use — estão desabilitadas)

Todas as outras skills (animate, design-skill, brainstorming, etc) não estão disponíveis pra este projeto.

---

## COMO USAR

**Invocar uma skill:**
```
/systematic-debugging
/code-review
/simplify
```

**O que esperar:**
- A skill carrega (pode demorar alguns segundos)
- Você responde 1-2 perguntas de contexto
- Ela executa a análise/verificação
- Resultado aparece no chat

---

## ECONOMIA DE TOKENS

✅ **Sempre use (sem custo extra):**
- Ler/editar arquivos
- Rodar testes locais
- Git commands

⚠️ **Use com propósito (médio/alto custo):**
- Code review só pra changes importantes
- Verification só antes de PR/merge
- Security review só pra auth/dados

❌ **Não use:**
- Skills bloqueadas (não funcionam)
- Multiple skills na mesma sessão (redundante)
- Verificação de trivialidades (economiza tokens)

---

## FOCO DO CLAUDIO

Este projeto é o **central do Claude Code** — monitora CLI, fatos, rate limits, caching. Mantenha:

- ✅ Código limpo e confiável
- ✅ Testes passando (rodar pelo PowerShell)
- ✅ Performance observada
- ❌ Sem dependências desnecessárias
- ❌ Sem abstrações antecipadas
