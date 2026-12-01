import { Component, type ReactNode } from 'react';

/**
 * Error Boundary global da SPA. Captura falhas de renderização do React (não de
 * promises/eventos assíncronos) e mostra uma tela de erro premium com a identidade
 * CBini. Logado via console para diagnóstico; em produção virá um POST para
 * `/api/audit` com a stack sanitizada (forado do escopo da 0.2.1).
 */
interface Props { children: ReactNode }
interface State { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  override componentDidCatch(error: Error, info: { componentStack?: string }): void {
    // Nunca exibe stack bruta ao usuário (risco de vazamento de paths internos).
    // eslint-disable-next-line no-console
    console.error('[cbini-ximport] erro de renderização', { name: error.name, message: error.message, info });
  }

  private reload = (): void => { window.location.reload(); };

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div role="alert" aria-live="assertive" style={{
          minHeight: '100vh',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: '#07070a', color: '#e8eaee', padding: 24,
          fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        }}>
          <div style={{
            maxWidth: 540, width: '100%',
            background: '#0f1115', border: '1px solid #252b36', borderRadius: 14,
            padding: 28, boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{
                width: 36, height: 36, borderRadius: 8,
                background: '#c8102e', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }} aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 17L9 11L13 15L21 7" /><path d="M14 7H21V14" />
                </svg>
              </div>
              <div>
                <h1 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>CBini XImport</h1>
                <p style={{ margin: 0, fontSize: 12, color: '#9aa3b2' }}>Falha de renderização em produção</p>
              </div>
            </div>

            <p style={{ fontSize: 13, color: '#9aa3b2', margin: '0 0 12px 0' }}>
              O painel encontrou um erro e foi interrompido para preservar o estado.
              Esta tela foi gerada pelo <strong>Error Boundary</strong> da aplicação.
            </p>

            <div id="xw-error-detail" style={{
              display: 'block', padding: '10px 12px',
              background: '#07070a', border: '1px solid #252b36', borderRadius: 8,
              fontFamily: 'JetBrains Mono, SFMono-Regular, Menlo, Consolas, monospace',
              fontSize: 12, color: '#fca5a5', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            }}>
              {this.state.error.name}: {this.state.error.message}
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
              <button
                type="button"
                onClick={this.reload}
                style={{
                  height: 36, padding: '0 14px', borderRadius: 10,
                  background: '#c8102e', color: '#fff', border: 'none', fontWeight: 600, fontSize: 13, cursor: 'pointer',
                }}
              >Recarregar painel</button>
              <button
                type="button"
                onClick={() => { window.location.hash = ''; this.setState({ error: null }); window.location.reload(); }}
                style={{
                  height: 36, padding: '0 14px', borderRadius: 10,
                  background: 'transparent', color: '#e8eaee', border: '1px solid #252b36',
                  fontWeight: 600, fontSize: 13, cursor: 'pointer',
                }}
              >Voltar à visão geral</button>
            </div>

            <p style={{ fontSize: 11, color: '#6b7280', marginTop: 18 }}>
              O incidente foi registrado no console do navegador. Os dados importados
              permanecem intactos — apenas a interface precisa ser recarregada.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
