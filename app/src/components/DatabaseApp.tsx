import { useMemo, useState } from 'react';
import { useAccount, usePublicClient, useReadContract } from 'wagmi';
import { Contract, ethers } from 'ethers';

import { CONTRACT_ABI, CONTRACT_ADDRESS } from '../config/contracts';
import { useEthersSigner } from '../hooks/useEthersSigner';
import { useZamaInstance } from '../hooks/useZamaInstance';
import { Header } from './Header';
import '../styles/DatabaseApp.css';

type LoadedRecord = {
  ciphertext: string;
  nonce: string;
  createdAt: bigint;
};

export function DatabaseApp() {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient();
  const signerPromise = useEthersSigner();
  const { instance, isLoading: zamaLoading, error: zamaError } = useZamaInstance();

  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [keySource, setKeySource] = useState<'generated' | 'decrypted' | null>(null);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyMessage, setKeyMessage] = useState<string | null>(null);

  const [secretDraft, setSecretDraft] = useState('');
  const [storeBusy, setStoreBusy] = useState(false);
  const [storeMessage, setStoreMessage] = useState<string | null>(null);

  const [recordIndex, setRecordIndex] = useState('');
  const [recordBusy, setRecordBusy] = useState(false);
  const [recordMessage, setRecordMessage] = useState<string | null>(null);
  const [loadedRecord, setLoadedRecord] = useState<LoadedRecord | null>(null);
  const [decryptedRecord, setDecryptedRecord] = useState<string | null>(null);

  const { data: hasKeyData, refetch: refetchHasKey } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'hasKey',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address,
    },
  });

  const { data: encryptedKey, refetch: refetchEncryptedKey } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getKey',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address,
    },
  });

  const { data: recordCountData, refetch: refetchRecordCount } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getRecordCount',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address,
    },
  });

  const hasKey = Boolean(hasKeyData);
  const recordCount = recordCountData ? Number(recordCountData as bigint) : 0;

  const activeKeyLabel = useMemo(() => {
    if (!activeKey) return 'Not loaded';
    return `${activeKey.slice(0, 6)}...${activeKey.slice(-4)}`;
  }, [activeKey]);

  const deriveAesKey = async (keyAddress: string) => {
    const hashed = ethers.keccak256(keyAddress as `0x${string}`);
    const keyBytes = ethers.getBytes(hashed);
    return crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  };

  const encryptSecret = async (keyAddress: string, message: string) => {
    const aesKey = await deriveAesKey(keyAddress);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(message);
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);

    return {
      ciphertext: ethers.hexlify(new Uint8Array(ciphertext)),
      nonce: ethers.hexlify(iv) as `0x${string}`,
    };
  };

  const decryptSecret = async (keyAddress: string, ciphertext: string, nonce: string) => {
    const aesKey = await deriveAesKey(keyAddress);
    const payload = ethers.getBytes(ciphertext as `0x${string}`);
    const iv = ethers.getBytes(nonce as `0x${string}`);
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, payload);
    return new TextDecoder().decode(new Uint8Array(decrypted));
  };

  const handleRegisterKey = async () => {
    if (!address || !instance || !signerPromise) {
      setKeyMessage('Connect your wallet and wait for the encryption service.');
      return;
    }

    setKeyBusy(true);
    setKeyMessage(null);

    try {
      const signer = await signerPromise;
      if (!signer) {
        setKeyMessage('Signer not available.');
        return;
      }

      const newKeyWallet = ethers.Wallet.createRandom();
      const input = instance.createEncryptedInput(CONTRACT_ADDRESS, address);
      input.addAddress(newKeyWallet.address);
      const encryptedInput = await input.encrypt();

      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.registerKey(encryptedInput.handles[0], encryptedInput.inputProof);
      await tx.wait();

      setActiveKey(newKeyWallet.address);
      setKeySource('generated');
      setKeyMessage('Encrypted key registered on-chain.');
      await refetchHasKey();
      await refetchEncryptedKey();
    } catch (error) {
      console.error('Failed to register key', error);
      setKeyMessage('Key registration failed. Please retry.');
    } finally {
      setKeyBusy(false);
    }
  };

  const handleDecryptKey = async () => {
    if (!address || !instance || !signerPromise) {
      setKeyMessage('Connect your wallet to decrypt the key.');
      return;
    }
    if (!hasKey || !encryptedKey || encryptedKey === ethers.ZeroHash) {
      setKeyMessage('No encrypted key found on-chain.');
      return;
    }

    setKeyBusy(true);
    setKeyMessage(null);

    try {
      const signer = await signerPromise;
      if (!signer) {
        setKeyMessage('Signer not available.');
        return;
      }

      const keypair = instance.generateKeypair();
      const handleContractPairs = [
        {
          handle: encryptedKey as string,
          contractAddress: CONTRACT_ADDRESS,
        },
      ];
      const startTimeStamp = Math.floor(Date.now() / 1000).toString();
      const durationDays = '10';
      const contractAddresses = [CONTRACT_ADDRESS];
      const eip712 = instance.createEIP712(keypair.publicKey, contractAddresses, startTimeStamp, durationDays);
      const signature = await signer.signTypedData(
        eip712.domain,
        {
          UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification,
        },
        eip712.message
      );

      const result = await instance.userDecrypt(
        handleContractPairs,
        keypair.privateKey,
        keypair.publicKey,
        signature.replace('0x', ''),
        contractAddresses,
        address,
        startTimeStamp,
        durationDays
      );

      const decryptedKey = result[encryptedKey as string];
      if (typeof decryptedKey === 'string') {
        setActiveKey(decryptedKey);
        setKeySource('decrypted');
        setKeyMessage('Key decrypted locally.');
      } else {
        setKeyMessage('Unable to decode key from decryption result.');
      }
    } catch (error) {
      console.error('Failed to decrypt key', error);
      setKeyMessage('Key decryption failed. Please retry.');
    } finally {
      setKeyBusy(false);
    }
  };

  const handleStoreSecret = async () => {
    if (!address || !signerPromise || !activeKey) {
      setStoreMessage('Load your secret key before storing records.');
      return;
    }
    if (!secretDraft.trim()) {
      setStoreMessage('Enter a message before encrypting.');
      return;
    }

    setStoreBusy(true);
    setStoreMessage(null);

    try {
      const signer = await signerPromise;
      if (!signer) {
        setStoreMessage('Signer not available.');
        return;
      }

      const encrypted = await encryptSecret(activeKey, secretDraft.trim());
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.addRecord(encrypted.ciphertext, encrypted.nonce);
      await tx.wait();

      setSecretDraft('');
      setStoreMessage('Encrypted record stored.');
      await refetchRecordCount();
    } catch (error) {
      console.error('Failed to store record', error);
      setStoreMessage('Record storage failed. Please retry.');
    } finally {
      setStoreBusy(false);
    }
  };

  const handleLoadRecord = async () => {
    if (!address || !publicClient) {
      setRecordMessage('Connect your wallet to load records.');
      return;
    }

    const index = Number(recordIndex);
    if (!Number.isInteger(index) || index < 0) {
      setRecordMessage('Enter a valid record index.');
      return;
    }
    if (recordCount === 0 || index >= recordCount) {
      setRecordMessage('Record index is out of range.');
      return;
    }

    setRecordBusy(true);
    setRecordMessage(null);
    setLoadedRecord(null);
    setDecryptedRecord(null);

    try {
      const result = await publicClient.readContract({
        address: CONTRACT_ADDRESS,
        abi: CONTRACT_ABI,
        functionName: 'getRecord',
        args: [address, BigInt(index)],
      });

      const [ciphertext, nonce, createdAt] = result as [string, string, bigint];
      setLoadedRecord({ ciphertext, nonce, createdAt });
    } catch (error) {
      console.error('Failed to load record', error);
      setRecordMessage('Unable to fetch record. Check the index.');
    } finally {
      setRecordBusy(false);
    }
  };

  const handleDecryptRecord = async () => {
    if (!activeKey || !loadedRecord) {
      setRecordMessage('Load a record and decrypt your key first.');
      return;
    }

    setRecordBusy(true);
    setRecordMessage(null);

    try {
      const plaintext = await decryptSecret(activeKey, loadedRecord.ciphertext, loadedRecord.nonce);
      setDecryptedRecord(plaintext);
    } catch (error) {
      console.error('Failed to decrypt record', error);
      setRecordMessage('Record decryption failed. Verify your key.');
    } finally {
      setRecordBusy(false);
    }
  };

  return (
    <div className="db-app">
      <Header />
      <main className="db-main">
        <section className="db-hero">
          <div className="db-hero-text">
            <p className="eyebrow">Encrypted Personal Database</p>
            <h2>Your private strings, sealed with FHE keys</h2>
            <p className="hero-subtitle">
              Generate a random address locally, lock it with Zama encryption, and use it to protect every record you store.
            </p>
          </div>
          <div className="db-hero-card">
            <div className="status-row">
              <span className="status-label">Wallet</span>
              <span className={`status-pill ${isConnected ? 'status-on' : 'status-off'}`}>
                {isConnected ? 'Connected' : 'Disconnected'}
              </span>
            </div>
            <div className="status-row">
              <span className="status-label">Chain</span>
              <span className="status-pill status-neutral">Sepolia</span>
            </div>
            <div className="status-row">
              <span className="status-label">Zama Relayer</span>
              <span className={`status-pill ${zamaLoading ? 'status-neutral' : zamaError ? 'status-off' : 'status-on'}`}>
                {zamaLoading ? 'Loading' : zamaError ? 'Unavailable' : 'Ready'}
              </span>
            </div>
            <div className="status-row">
              <span className="status-label">On-chain Key</span>
              <span className={`status-pill ${hasKey ? 'status-on' : 'status-off'}`}>
                {hasKey ? 'Registered' : 'Missing'}
              </span>
            </div>
          </div>
        </section>

        <section className="db-grid">
          <div className="panel">
            <div className="panel-header">
              <h3>Key Vault</h3>
              <p>Generate or unlock the address that encrypts every record.</p>
            </div>
            <div className="panel-body">
              <div className="info-row">
                <span className="info-label">Active key</span>
                <span className="info-value">{activeKeyLabel}</span>
              </div>
              <div className="info-row">
                <span className="info-label">Source</span>
                <span className="info-value">{keySource ?? 'N/A'}</span>
              </div>
              <div className="button-row">
                <button
                  className="primary-button"
                  onClick={handleRegisterKey}
                  disabled={keyBusy || zamaLoading || !isConnected}
                >
                  {keyBusy ? 'Working...' : 'Generate & Register Key'}
                </button>
                <button
                  className="secondary-button"
                  onClick={handleDecryptKey}
                  disabled={keyBusy || !isConnected || !hasKey}
                >
                  {keyBusy ? 'Working...' : 'Decrypt Key From Chain'}
                </button>
              </div>
              {keyMessage && <p className="panel-message">{keyMessage}</p>}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <h3>Encrypt & Store</h3>
              <p>Turn a string into ciphertext using your key address.</p>
            </div>
            <div className="panel-body">
              <label className="field-label" htmlFor="secret-input">
                Plaintext string
              </label>
              <textarea
                id="secret-input"
                className="text-area"
                rows={4}
                value={secretDraft}
                onChange={(event) => setSecretDraft(event.target.value)}
                placeholder="Write a secret string to encrypt..."
              />
              <div className="button-row">
                <button
                  className="primary-button"
                  onClick={handleStoreSecret}
                  disabled={storeBusy || !activeKey || !isConnected}
                >
                  {storeBusy ? 'Encrypting...' : 'Encrypt & Store'}
                </button>
              </div>
              {storeMessage && <p className="panel-message">{storeMessage}</p>}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <h3>Decrypt Records</h3>
              <p>Fetch a record, then decrypt it with your key address.</p>
            </div>
            <div className="panel-body">
              <div className="info-row">
                <span className="info-label">Total records</span>
                <span className="info-value">{recordCount}</span>
              </div>
              <label className="field-label" htmlFor="record-index">
                Record index
              </label>
              <input
                id="record-index"
                className="text-input"
                type="number"
                min={0}
                value={recordIndex}
                onChange={(event) => setRecordIndex(event.target.value)}
                placeholder="0"
              />
              <div className="button-row">
                <button
                  className="secondary-button"
                  onClick={handleLoadRecord}
                  disabled={recordBusy || !isConnected}
                >
                  {recordBusy ? 'Loading...' : 'Load Record'}
                </button>
                <button
                  className="primary-button"
                  onClick={handleDecryptRecord}
                  disabled={recordBusy || !loadedRecord || !activeKey}
                >
                  {recordBusy ? 'Decrypting...' : 'Decrypt Record'}
                </button>
              </div>

              {loadedRecord && (
                <div className="record-preview">
                  <div>
                    <span className="info-label">Ciphertext</span>
                    <p className="mono">{loadedRecord.ciphertext.slice(0, 48)}...</p>
                  </div>
                  <div>
                    <span className="info-label">Created</span>
                    <p className="info-value">
                      {new Date(Number(loadedRecord.createdAt) * 1000).toLocaleString()}
                    </p>
                  </div>
                </div>
              )}

              {decryptedRecord && (
                <div className="decrypted-box">
                  <span className="info-label">Decrypted string</span>
                  <p>{decryptedRecord}</p>
                </div>
              )}

              {recordMessage && <p className="panel-message">{recordMessage}</p>}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
