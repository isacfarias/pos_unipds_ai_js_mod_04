//exemplo para implementação dentro do padrão de reflection
const veredictSchema = z.object({
    approved: z.boolean(),
    feedback: z.string().describe("se aprovado: o que corrigir, em especifico e acionavel"),
});

async function critique(input:string, result: ReasoningResult) {
    return createModel().withStructuredObject(veredictSchema).invoke([
        ["system", CRITIQUE_PROMPT],
        ["user", `Pedido: ${input} \nObservações: ${observationsOf(result.trace)}\nRespostas: ${result.answer}`],
    ])
    
}