import { FhevmType } from "@fhevm/hardhat-plugin";
import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { getBytes, keccak256 } from "ethers";

function toHex(bytes: Uint8Array) {
  return `0x${Buffer.from(bytes).toString("hex")}`;
}

function toBytes(hexValue: string) {
  return Buffer.from(hexValue.replace(/^0x/, ""), "hex");
}

function deriveKey(addressValue: string) {
  const normalized = addressValue.trim();
  if (!normalized.startsWith("0x") || normalized.length !== 42) {
    throw new Error("Invalid address format for key derivation.");
  }
  return Buffer.from(getBytes(keccak256(normalized)));
}

task("task:address", "Prints the EncryptedDatabase address").setAction(
  async function (_taskArguments: TaskArguments, hre) {
    const { deployments } = hre;
    const deployment = await deployments.get("EncryptedDatabase");
    console.log("EncryptedDatabase address is " + deployment.address);
  }
);

task("task:register-key", "Registers an encrypted key")
  .addOptionalParam("address", "Optionally specify the contract address")
  .addOptionalParam("key", "Optional address to encrypt as the key")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { deployments, ethers, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const deployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("EncryptedDatabase");

    const signers = await ethers.getSigners();
    const keyAddress = taskArguments.key ?? ethers.Wallet.createRandom().address;

    const encryptedInput = await fhevm
      .createEncryptedInput(deployment.address, signers[0].address)
      .addAddress(keyAddress)
      .encrypt();

    const contract = await ethers.getContractAt("EncryptedDatabase", deployment.address);
    const tx = await contract
      .connect(signers[0])
      .registerKey(encryptedInput.handles[0], encryptedInput.inputProof);
    console.log(`Wait for tx:${tx.hash}...`);
    await tx.wait();

    console.log(`Registered encrypted key for ${signers[0].address}`);
    console.log(`Clear key address: ${keyAddress}`);
  });

task("task:decrypt-key", "Decrypts the stored key for a user")
  .addOptionalParam("address", "Optionally specify the contract address")
  .addOptionalParam("user", "User address to decrypt for")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { deployments, ethers, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const deployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("EncryptedDatabase");

    const signers = await ethers.getSigners();
    const userAddress = taskArguments.user ?? signers[0].address;

    const contract = await ethers.getContractAt("EncryptedDatabase", deployment.address);
    const encryptedKey = await contract.getKey(userAddress);

    const decryptedKey = await fhevm.userDecryptEaddress(
      FhevmType.eaddress,
      encryptedKey,
      deployment.address,
      signers[0]
    );

    console.log(`Encrypted key handle: ${encryptedKey}`);
    console.log(`Decrypted key address: ${decryptedKey}`);
  });

task("task:add-record", "Encrypts and stores a record")
  .addOptionalParam("address", "Optionally specify the contract address")
  .addParam("message", "Plaintext message to encrypt")
  .addParam("key", "Cleartext address used as the encryption key")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { deployments, ethers } = hre;

    const deployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("EncryptedDatabase");

    const signers = await ethers.getSigners();
    const key = deriveKey(taskArguments.key);
    const nonce = randomBytes(12);

    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    const ciphertext = Buffer.concat([cipher.update(taskArguments.message, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const packed = Buffer.concat([ciphertext, tag]);

    const contract = await ethers.getContractAt("EncryptedDatabase", deployment.address);
    const tx = await contract
      .connect(signers[0])
      .addRecord(toHex(packed), toHex(nonce) as `0x${string}`);
    console.log(`Wait for tx:${tx.hash}...`);
    await tx.wait();

    console.log(`Record stored for ${signers[0].address}`);
  });

task("task:get-record", "Fetches a record and optionally decrypts it")
  .addOptionalParam("address", "Optionally specify the contract address")
  .addParam("index", "Record index")
  .addOptionalParam("user", "User address to read for")
  .addOptionalParam("key", "Cleartext address used to decrypt")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { deployments, ethers } = hre;

    const deployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("EncryptedDatabase");

    const signers = await ethers.getSigners();
    const userAddress = taskArguments.user ?? signers[0].address;
    const index = BigInt(taskArguments.index);

    const contract = await ethers.getContractAt("EncryptedDatabase", deployment.address);
    const result = await contract.getRecord(userAddress, index);

    const ciphertext = result[0] as string;
    const nonce = result[1] as string;
    const createdAt = result[2] as bigint;

    console.log(`Record ${index} for ${userAddress}`);
    console.log(`Ciphertext: ${ciphertext}`);
    console.log(`Nonce: ${nonce}`);
    console.log(`CreatedAt: ${createdAt.toString()}`);

    if (taskArguments.key) {
      const key = deriveKey(taskArguments.key);
      const packed = toBytes(ciphertext);
      const nonceBytes = toBytes(nonce);
      const tag = packed.subarray(packed.length - 16);
      const encrypted = packed.subarray(0, packed.length - 16);

      const decipher = createDecipheriv("aes-256-gcm", key, nonceBytes);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]);

      console.log(`Decrypted message: ${plaintext.toString("utf8")}`);
    }
  });
