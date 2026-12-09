import { RpcTarget } from 'cloudflare:workers';
import type { Sandbox } from '@seoagentmcp/mcp';

type Call = Parameters<Sandbox>[0]['call'];

class SeoHost extends RpcTarget {
  constructor(private readonly run: Call) {
    super();
  }

  call(method: string, args: unknown) {
    return this.run(method, args);
  }
}

/** Runs agent code in a fresh isolate with no outbound network and no bindings but the `host` argument. */
export const sandboxFor =
  (loader: WorkerLoader): Sandbox =>
  ({ source, call, cpuMs }) => {
    // note: cpuMs is not enforced by local workerd and the loader has no memory limit, so a sync loop or a huge allocation in agent code hangs or aborts a local run; production enforces cpuMs, check there.
    const worker = loader.load({
      compatibilityDate: '2026-11-01',
      mainModule: 'main.js',
      modules: { 'main.js': source },
      env: {},
      globalOutbound: null,
      limits: { cpuMs },
    });
    const entry = worker.getEntrypoint() as unknown as { run(host: SeoHost): Promise<unknown> };
    return entry.run(new SeoHost(call));
  };
