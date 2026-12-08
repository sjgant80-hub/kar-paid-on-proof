// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

// Test-only contract buyer that does NOT answer trustsValidator: it forwards any call and accepts any
// ERC-1271 signature (so it can be bound as an agentWallet). The gate must refuse it at openJob.
contract MockForwarder {
    function exec(address to, bytes calldata data) external returns (bytes memory ret) {
        bool ok;
        (ok, ret) = to.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) {
        return 0x1626ba7e;
    }
}
