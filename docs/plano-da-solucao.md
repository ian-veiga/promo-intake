# Plano da solução: cadastro de promoções semanais

**1. Qual é o problema?**
Toda semana o time comercial manda uma planilha de promoções e uma pessoa digita linha por linha no sistema de gestão (ERP). Isso toma horas e deixa passar erros caros. Na planilha de 30/11, com 150 linhas, metade tinha algum problema: produtos que não existem, lojas fechadas, datas invertidas, linhas repetidas e preços abaixo do custo (alguns com 90% de desconto, quase certamente erro de digitação). Digitando à mão, esses erros chegam ao caixa da loja.

**2. Quem é afetado?**
Quem digita as promoções no sistema, que perde horas por semana. O time comercial, que espera a promoção valer na data certa. As lojas, que vendem com o preço cadastrado. E a diretoria, que paga a conta de um preço abaixo do custo.

**3. Qual é a solução?**
Um site onde se envia a planilha. Em segundos, cada linha cai em uma de três listas, sempre com o motivo:
- **Cadastrada:** está tudo certo e a promoção já fica registrada.
- **Em revisão:** é possível cadastrar, mas há risco (preço abaixo do custo, desconto muito alto, duas promoções brigando pelo mesmo produto e loja). Uma pessoa aprova ou rejeita com um clique.
- **Rejeitada:** não dá para cadastrar (produto ou loja inexistente, loja fechada, data faltando, promoção que já acabou). Volta para o comercial corrigir.

Quem decide cada caso são regras fixas, sempre iguais. A inteligência artificial entra só para ajudar a pessoa: explica em português simples o que há de errado em cada linha, lê planilhas com colunas de nomes diferentes (o usuário confirma antes) e sugere o produto certo quando a descrição não bate. Ela nunca cadastra nada sozinha. Um painel mostra os totais, os motivos de rejeição e onde estão os problemas, por exemplo a loja que mais manda linhas com erro.

**4. Como saberemos que funcionou?**
- **% de linhas cadastradas sem ninguém precisar mexer.** Na primeira planilha, foram 76 de 150 (51%). A meta é subir esse número com o comercial corrigindo a origem dos erros.
- **Horas de digitação economizadas por semana**, medidas comparando o tempo de hoje com o tempo gasto só na revisão das exceções.

**5. Quais são os riscos?**
- **Cadastrar um preço errado.** Para reduzir: qualquer preço abaixo do custo, desconto acima de 50% ou preço maior que o atual vai para revisão, nunca entra direto. O próprio banco de dados também recusa promoções sobrepostas e lojas fechadas, como segunda trava.
- **A inteligência artificial inventar algo.** Para reduzir: ela não decide nada. Toda explicação é conferida automaticamente, e se citar um número que não está na linha é descartada. Se ela ficar fora do ar, o site continua funcionando com mensagens fixas.
- **Enviar a mesma planilha duas vezes.** O sistema reconhece o arquivo repetido e recusa.
- **Uma planilha num formato nunca visto.** O sistema mostra como entendeu cada coluna e pede confirmação antes de gravar.

**6. O que fica de fora da primeira versão?**
- **Editar ou cancelar promoções já cadastradas.** Exige controle de quem pode mexer e histórico de alterações. Na v1, a correção vem numa nova planilha.
- **Login e permissões.** Não é exigido nesta fase, e o link é aberto.
- **Corrigir sozinho datas invertidas ou preços suspeitos.** Adivinhar margem é decisão de gente, não do sistema.
- **Integração real com o ERP.** Aqui, a tabela de promoções cadastradas faz esse papel.

---

**(a) O que a solução nunca deve fazer sozinha?**
Cadastrar uma promoção duvidosa, "consertar" um valor que conseguiu ler (uma loja "F0A" não vira "F04") ou escolher entre dois preços que brigam pela mesma loja e período. Nesses casos ela para e uma pessoa decide.

**(b) Como você sabe que ela cadastrou certo?**
1. A planilha de exemplo tem o resultado esperado conferido linha a linha (76 cadastradas, 35 em revisão, 39 rejeitadas), e um teste automático confirma isso a cada mudança no sistema.
2. O banco de dados recusa dados impossíveis, como promoção sobreposta ou loja fechada, mesmo que algo passe pela primeira checagem.
3. Toda promoção cadastrada aponta para a linha original da planilha de onde veio.
4. A cada envio o banco confere que recebidas = cadastradas + em revisão + rejeitadas, e o painel mostra essa conta.
