/**
 * Dev-only stand-in for MercadoPago.js V2. The real SDK renders secure iframes that
 * cannot load in the local mock environment, so this renders plain inputs instead and
 * resolves a fake card token. Never imported by the production entry point.
 */
export function installMockMercadoPago(): void {
  class MockField {
    private input?: HTMLInputElement;
    constructor(private readonly options: { placeholder?: string } = {}) {}
    mount(containerId: string): MockField {
      const host = document.getElementById(containerId.replace(/^#/, ''));
      if (host) {
        this.input = document.createElement('input');
        this.input.placeholder = this.options.placeholder ?? '';
        this.input.setAttribute('style', 'width:100%;height:100%;border:0;outline:0;background:transparent;font:inherit;');
        host.appendChild(this.input);
      }
      return this;
    }
    unmount(): void {
      this.input?.remove();
    }
  }

  (window as any).MercadoPago = class {
    fields = {
      create: (_type: string, options?: { placeholder?: string }) => new MockField(options),
      createCardToken: async () => ({ id: 'mock-card-token' }),
    };
  };
}
