//Referencia para implementação do retorno de status da aplicação

const statusSchema = z.object({
   status: z.object({indicador: z.string(), description: z.string()})
})

const STATUS_URL = {
   github: "https://githubstatus.com/api/v2/status.json",
   cloudflare: "https://www.cloudflarestatus.com/api/v2/status.json"
} as const;

async function fecthProviderStatus(provider: keyof typeof STATUS_URL, doFetch = fetch ): Promise<string> {

   for (let attempt = 1; attempt <= 2; attempt++) {
      try {

         const response = await doFetch(STATUS_URL[provider], {signal: AbortSignal.timeout(5000)});
         if (response.status >= 500) throw new Error(`upstream: ${response.status}`);
         if (!response.ok) return `status page de ${provider} respondeu HTTP ${response.status}`;
         const { status } = statusSchema.parse(await response.json());
         return `${provider} está ${status.indicador} - ${status.description}`;
      } catch (error) {
         console.error(`Attempt ${attempt} failed:`, error);
         if (attempt === 2) {
            return `Não consegui consultar o status de ${provider} (${(error as Error).message}).
            Responda com base nos alertas internos e avise o plantonista da limitação`;
         }
      }
      return "unreachable";
   }
}

