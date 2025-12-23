// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, eaddress, externalEaddress} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title EncryptedDatabase
/// @notice Stores an encrypted address as a user key and encrypted records as ciphertext bytes.
contract EncryptedDatabase is ZamaEthereumConfig {
    struct Record {
        bytes ciphertext;
        bytes12 nonce;
        uint256 createdAt;
    }

    mapping(address => eaddress) private _userKeys;
    mapping(address => bool) private _hasKey;
    mapping(address => Record[]) private _records;

    event KeyRegistered(address indexed user);
    event RecordAdded(address indexed user, uint256 index);

    /// @notice Registers or replaces the encrypted key for a user.
    function registerKey(externalEaddress encryptedKey, bytes calldata inputProof) external {
        eaddress key = FHE.fromExternal(encryptedKey, inputProof);

        _userKeys[msg.sender] = key;
        _hasKey[msg.sender] = true;

        FHE.allowThis(key);
        FHE.allow(key, msg.sender);

        emit KeyRegistered(msg.sender);
    }

    /// @notice Returns whether a user has registered a key.
    function hasKey(address user) external view returns (bool) {
        return _hasKey[user];
    }

    /// @notice Returns the encrypted key handle for a user.
    function getKey(address user) external view returns (eaddress) {
        return _userKeys[user];
    }

    /// @notice Stores an encrypted record for the caller.
    function addRecord(bytes calldata ciphertext, bytes12 nonce) external returns (uint256) {
        require(_hasKey[msg.sender], "Key not registered");

        _records[msg.sender].push(
            Record({
                ciphertext: ciphertext,
                nonce: nonce,
                createdAt: block.timestamp
            })
        );

        uint256 index = _records[msg.sender].length - 1;
        emit RecordAdded(msg.sender, index);
        return index;
    }

    /// @notice Returns the number of records for a user.
    function getRecordCount(address user) external view returns (uint256) {
        return _records[user].length;
    }

    /// @notice Returns a record for a user by index.
    function getRecord(address user, uint256 index) external view returns (bytes memory, bytes12, uint256) {
        require(index < _records[user].length, "Invalid index");

        Record storage record = _records[user][index];
        return (record.ciphertext, record.nonce, record.createdAt);
    }
}
