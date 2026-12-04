// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {TukarSlot} from "../src/TukarSlot.sol";

contract TukarSlotTest is Test {
    bytes32 internal constant SEAT_ID = keccak256("A-07");
    uint256 internal constant PRICE = 2_000_000;

    MockTUSD8 internal token;
    TukarSlot internal market;
    address internal seller = address(0xA11CE);
    address internal buyer = address(0xB0B);
    address internal otherBuyer = address(0xC0C);
    uint64 internal deadline;

    event SeatTransferred(
        bytes32 indexed seatId,
        uint64 indexed offerId,
        address indexed from,
        address to,
        uint256 price
    );

    function setUp() public {
        token = new MockTUSD8();
        deadline = uint64(block.timestamp + 1 days);
        market = new TukarSlot(token, deadline);
        market.issueSeat(SEAT_ID, seller, PRICE);
        token.mint(buyer, 5_000_000);
        token.mint(otherBuyer, 5_000_000);
    }

    function _open() internal returns (uint64 offerId) {
        vm.prank(seller);
        offerId = market.openOffer(SEAT_ID);
    }

    function _approve(address account) internal {
        vm.prank(account);
        token.approve(address(market), PRICE);
    }

    function _assertOpen(uint64 offerId) internal view {
        TukarSlot.Seat memory seat = market.getSeat(SEAT_ID);
        assertEq(seat.holder, seller);
        assertEq(seat.price, PRICE);
        assertEq(seat.offerId, offerId);
        assertEq(uint8(seat.offerStatus), uint8(TukarSlot.OfferStatus.Open));
    }

    function testPurchasePaysExactlyAndTransfersSeat() public {
        uint64 offerId = _open();
        _approve(buyer);
        vm.expectEmit(true, true, true, true, address(market));
        emit SeatTransferred(SEAT_ID, offerId, seller, buyer, PRICE);
        vm.prank(buyer);
        market.buySeat(SEAT_ID, offerId);
        assertEq(token.balanceOf(buyer), 3_000_000);
        assertEq(token.balanceOf(seller), PRICE);
        TukarSlot.Seat memory seat = market.getSeat(SEAT_ID);
        assertEq(seat.holder, buyer);
        assertEq(uint8(seat.offerStatus), uint8(TukarSlot.OfferStatus.Sold));
    }

    function testInsufficientAllowanceRollsBack() public {
        uint64 offerId = _open();
        vm.prank(buyer);
        vm.expectRevert();
        market.buySeat(SEAT_ID, offerId);
        _assertOpen(offerId);
        assertEq(token.balanceOf(buyer), 5_000_000);
        assertEq(token.balanceOf(seller), 0);
    }

    function testInsufficientBalanceRollsBack() public {
        uint64 offerId = _open();
        address poorBuyer = address(0xBAD);
        _approve(poorBuyer);
        vm.prank(poorBuyer);
        vm.expectRevert();
        market.buySeat(SEAT_ID, offerId);
        _assertOpen(offerId);
        assertEq(token.balanceOf(poorBuyer), 0);
        assertEq(token.balanceOf(seller), 0);
    }

    function testOnlyOrganizerCanIssueAndInputsValidated() public {
        vm.prank(seller);
        vm.expectRevert(TukarSlot.OnlyOrganizer.selector);
        market.issueSeat(keccak256("A-08"), seller, PRICE);
        vm.expectRevert(TukarSlot.SeatAlreadyExists.selector);
        market.issueSeat(SEAT_ID, seller, PRICE);
        vm.expectRevert(TukarSlot.InvalidAddress.selector);
        market.issueSeat(keccak256("A-08"), address(0), PRICE);
        vm.expectRevert(TukarSlot.InvalidPrice.selector);
        market.issueSeat(keccak256("A-08"), seller, 0);
    }

    function testOnlyHolderCanOpenOrCancel() public {
        vm.prank(buyer);
        vm.expectRevert(TukarSlot.NotHolder.selector);
        market.openOffer(SEAT_ID);
        uint64 offerId = _open();
        vm.prank(buyer);
        vm.expectRevert(TukarSlot.NotHolder.selector);
        market.cancelOffer(SEAT_ID);
        _assertOpen(offerId);
    }

    function testCannotBuyOwnSeat() public {
        uint64 offerId = _open();
        vm.prank(seller);
        vm.expectRevert(TukarSlot.CannotBuyOwnSeat.selector);
        market.buySeat(SEAT_ID, offerId);
        _assertOpen(offerId);
    }

    function testCannotBuySameOfferTwice() public {
        uint64 offerId = _open();
        _approve(buyer);
        _approve(otherBuyer);
        vm.prank(buyer);
        market.buySeat(SEAT_ID, offerId);
        vm.prank(otherBuyer);
        vm.expectRevert(TukarSlot.OfferNotOpen.selector);
        market.buySeat(SEAT_ID, offerId);
        assertEq(token.balanceOf(otherBuyer), 5_000_000);
        assertEq(token.balanceOf(seller), PRICE);
    }

    function testCancelledOfferCannotBeBought() public {
        uint64 offerId = _open();
        vm.prank(seller);
        market.cancelOffer(SEAT_ID);
        _approve(buyer);
        vm.prank(buyer);
        vm.expectRevert(TukarSlot.OfferNotOpen.selector);
        market.buySeat(SEAT_ID, offerId);
        assertEq(token.balanceOf(buyer), 5_000_000);
        assertEq(token.balanceOf(seller), 0);
    }

    function testReopenedOfferRejectsOldId() public {
        uint64 oldId = _open();
        vm.prank(seller);
        market.cancelOffer(SEAT_ID);
        uint64 newId = _open();
        assertEq(newId, oldId + 1);
        _approve(buyer);
        vm.prank(buyer);
        vm.expectRevert(TukarSlot.StaleOffer.selector);
        market.buySeat(SEAT_ID, oldId);
        _assertOpen(newId);
        assertEq(token.balanceOf(buyer), 5_000_000);
    }

    function testNewHolderCanRelistButOldIdStaysInvalid() public {
        uint64 oldId = _open();
        _approve(buyer);
        vm.prank(buyer);
        market.buySeat(SEAT_ID, oldId);

        vm.prank(buyer);
        uint64 newId = market.openOffer(SEAT_ID);
        assertEq(newId, oldId + 1);
        _approve(otherBuyer);

        vm.prank(otherBuyer);
        vm.expectRevert(TukarSlot.StaleOffer.selector);
        market.buySeat(SEAT_ID, oldId);
        assertEq(token.balanceOf(otherBuyer), 5_000_000);

        vm.prank(otherBuyer);
        market.buySeat(SEAT_ID, newId);
        assertEq(market.getSeat(SEAT_ID).holder, otherBuyer);
        assertEq(token.balanceOf(otherBuyer), 3_000_000);
        assertEq(token.balanceOf(buyer), 5_000_000);
    }

    function testOpenAtDeadlineReverts() public {
        vm.warp(deadline);
        vm.prank(seller);
        vm.expectRevert(TukarSlot.TransferClosed.selector);
        market.openOffer(SEAT_ID);
    }

    function testBuyAtDeadlineReverts() public {
        uint64 offerId = _open();
        _approve(buyer);
        vm.warp(deadline);
        vm.prank(buyer);
        vm.expectRevert(TukarSlot.TransferClosed.selector);
        market.buySeat(SEAT_ID, offerId);
        _assertOpen(offerId);
        assertEq(token.balanceOf(buyer), 5_000_000);
    }

    function testOpenAndBuyAfterDeadlineRevert() public {
        uint64 offerId = _open();
        _approve(buyer);
        vm.warp(deadline + 1);
        vm.prank(seller);
        vm.expectRevert(TukarSlot.TransferClosed.selector);
        market.openOffer(SEAT_ID);
        vm.prank(buyer);
        vm.expectRevert(TukarSlot.TransferClosed.selector);
        market.buySeat(SEAT_ID, offerId);
    }
}
