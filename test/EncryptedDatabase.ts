import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { getBytes, keccak256 } from "ethers";
import { ethers, fhevm } from "hardhat";

function deriveKey(addressValue: string) {
  if (!addressValue.startsWith("0x") || addressValue.length !== 42) {
    throw new Error("Invalid address format.");
  }
  return Buffer.from(getBytes(keccak256(addressValue)));
}

function encryptMessage(message: string, addressValue: string) {
  const key = deriveKey(addressValue);
  const nonce = randomBytes(12);

  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(message, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const packed = Buffer.concat([ciphertext, tag]);

  return {
    ciphertext: `0x${packed.toString("hex")}`,
    nonce: `0x${nonce.toString("hex")}` as `0x${string}`,
  };
}

function decryptMessage(ciphertext: string, nonce: string, addressValue: string) {
  const key = deriveKey(addressValue);
  const packed = Buffer.from(ciphertext.replace(/^0x/, ""), "hex");
  const nonceBytes = Buffer.from(nonce.replace(/^0x/, ""), "hex");

  const tag = packed.subarray(packed.length - 16);
  const encrypted = packed.subarray(0, packed.length - 16);

  const decipher = createDecipheriv("aes-256-gcm", key, nonceBytes);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return plaintext.toString("utf8");
}

describe("EncryptedDatabase", function () {
  beforeEach(async function () {
    await fhevm.initializeCLIApi();
  });

  it("registers and decrypts the user key", async function () {
    const [owner] = await ethers.getSigners();
    const factory = await ethers.getContractFactory("EncryptedDatabase");
    const contract = await factory.deploy();
    const contractAddress = await contract.getAddress();

    const randomAddress = ethers.Wallet.createRandom().address;
    const encryptedInput = await fhevm
      .createEncryptedInput(contractAddress, owner.address)
      .addAddress(randomAddress)
      .encrypt();

    await contract.registerKey(encryptedInput.handles[0], encryptedInput.inputProof);

    expect(await contract.hasKey(owner.address)).to.equal(true);

    const encryptedKey = await contract.getKey(owner.address);
    const decryptedKey = await fhevm.userDecryptEaddress(
      FhevmType.eaddress,
      encryptedKey,
      contractAddress,
      owner
    );

    expect(decryptedKey).to.equal(randomAddress);
  });

  it("stores and decrypts encrypted records", async function () {
    const [owner, other] = await ethers.getSigners();
    const factory = await ethers.getContractFactory("EncryptedDatabase");
    const contract = await factory.deploy();
    const contractAddress = await contract.getAddress();

    const randomAddress = ethers.Wallet.createRandom().address;
    const encryptedInput = await fhevm
      .createEncryptedInput(contractAddress, owner.address)
      .addAddress(randomAddress)
      .encrypt();

    await contract.registerKey(encryptedInput.handles[0], encryptedInput.inputProof);

    const { ciphertext, nonce } = encryptMessage("hello secure world", randomAddress);
    await contract.addRecord(ciphertext, nonce);

    await expect(contract.connect(other).addRecord(ciphertext, nonce)).to.be.revertedWith("Key not registered");

    const count = await contract.getRecordCount(owner.address);
    expect(count).to.equal(1n);

    const record = await contract.getRecord(owner.address, 0);
    expect(record[0]).to.equal(ciphertext);
    expect(record[1]).to.equal(nonce);

    const decrypted = decryptMessage(record[0], record[1], randomAddress);
    expect(decrypted).to.equal("hello secure world");
  });
});
