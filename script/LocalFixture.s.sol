// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {TukarSlot} from "../src/TukarSlot.sol";

/// @notice Hanya untuk Anvil chain 31337; akun lokal disediakan oleh node.
contract LocalFixture is Script {
    error WrongChain();

    function run() external {
        if (block.chainid != 31337) revert WrongChain();

        address seller = vm.envAddress("SELLER_ADDRESS");
        address buyer = vm.envAddress("BUYER_ADDRESS");
        bytes32 seatId = keccak256(bytes("A-07"));

        vm.startBroadcast();
        MockTUSD8 token = new MockTUSD8();
        TukarSlot market = new TukarSlot(token, uint64(block.timestamp + 7 days));
        market.issueSeat(seatId, seller, 2_000_000);
        token.mint(buyer, 10_000_000);
        vm.stopBroadcast();

        console2.log("Mock tUSD8:", address(token));
        console2.log("TukarSlot:", address(market));
        console2.log("A-07 seatId:");
        console2.logBytes32(seatId);
    }
}
