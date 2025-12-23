import { ConnectButton } from '@rainbow-me/rainbowkit';
import '../styles/Header.css';

export function Header() {
  return (
    <header className="header">
      <div className="header-container">
        <div className="header-content">
          <div className="header-left">
            <h1 className="header-title">SecureFHE Vault</h1>
            <p className="header-subtitle">Encrypt strings with a private address key</p>
          </div>
          <ConnectButton />
        </div>
      </div>
    </header>
  );
}
