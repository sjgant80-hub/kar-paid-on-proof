// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

// Test-only stand-in with the reference ERC-8004 Validation Registry's timing: lastUpdate is set when the
// request is made, and responseHash stays 0 until the validator answers (the reference keeps a separate
// hasResponse flag). The gate must not read a pending request as an answer. Only what the gate reads is
// modelled here; there is no access control and no summary.
contract RefValidationRegistry {
    struct Status {
        address validatorAddress;
        uint256 agentId;
        uint8 response;
        bytes32 responseHash;
        string tag;
        uint256 lastUpdate;
        bool hasResponse;
    }

    mapping(bytes32 => Status) private _status;

    function validationRequest(address validatorAddress, uint256 agentId, string calldata, bytes32 requestHash) external {
        Status storage s = _status[requestHash];
        s.validatorAddress = validatorAddress;
        s.agentId = agentId;
        s.lastUpdate = block.timestamp;
    }

    function validationResponse(bytes32 requestHash, uint8 response, string calldata, bytes32 responseHash, string calldata tag) external {
        Status storage s = _status[requestHash];
        require(msg.sender == s.validatorAddress, "not the validator");
        s.response = response;
        s.responseHash = responseHash;
        s.tag = tag;
        s.lastUpdate = block.timestamp;
        s.hasResponse = true;
    }

    function getValidationStatus(bytes32 requestHash)
        external
        view
        returns (address validatorAddress, uint256 agentId, uint8 response, bytes32 responseHash, string memory tag, uint256 lastUpdate)
    {
        Status storage s = _status[requestHash];
        return (s.validatorAddress, s.agentId, s.response, s.responseHash, s.tag, s.lastUpdate);
    }

    function hasResponse(bytes32 requestHash) external view returns (bool) {
        return _status[requestHash].hasResponse;
    }
}
