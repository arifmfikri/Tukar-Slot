// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Hak kursi untuk satu acara. Panitia hanya dapat menerbitkan kursi awal.
contract TukarSlot is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum OfferStatus {
        None,
        Open,
        Cancelled,
        Sold
    }

    struct Seat {
        address holder;
        uint256 price;
        uint64 offerId;
        address seller;
        OfferStatus offerStatus;
    }

    error OnlyOrganizer();
    error InvalidAddress();
    error InvalidPrice();
    error InvalidDeadline();
    error SeatAlreadyExists();
    error SeatNotFound();
    error NotHolder();
    error OfferAlreadyOpen();
    error OfferNotOpen();
    error TransferClosed();
    error StaleOffer();
    error CannotBuyOwnSeat();

    event SeatIssued(bytes32 indexed seatId, address indexed holder, uint256 price);
    event OfferOpened(
        bytes32 indexed seatId, uint64 indexed offerId, address indexed seller, uint256 price
    );
    event OfferCancelled(bytes32 indexed seatId, uint64 indexed offerId);
    event SeatTransferred(
        bytes32 indexed seatId,
        uint64 indexed offerId,
        address indexed seller,
        address buyer,
        uint256 price
    );

    address public immutable organizer;
    IERC20 public immutable paymentToken;
    uint64 public immutable transferDeadline;

    mapping(bytes32 => Seat) private _seats;

    constructor(IERC20 token, uint64 deadline) {
        if (address(token) == address(0)) revert InvalidAddress();
        if (deadline <= block.timestamp) revert InvalidDeadline();
        organizer = msg.sender;
        paymentToken = token;
        transferDeadline = deadline;
    }

    function issueSeat(bytes32 seatId, address holder, uint256 price) external {
        if (msg.sender != organizer) revert OnlyOrganizer();
        if (holder == address(0)) revert InvalidAddress();
        if (price == 0) revert InvalidPrice();
        if (_seats[seatId].holder != address(0)) revert SeatAlreadyExists();

        _seats[seatId].holder = holder;
        _seats[seatId].price = price;
        emit SeatIssued(seatId, holder, price);
    }

    function openOffer(bytes32 seatId) external returns (uint64 offerId) {
        _requireBeforeDeadline();
        Seat storage seat = _seat(seatId);
        if (msg.sender != seat.holder) revert NotHolder();
        if (seat.offerStatus == OfferStatus.Open) revert OfferAlreadyOpen();

        offerId = ++seat.offerId;
        seat.seller = msg.sender;
        seat.offerStatus = OfferStatus.Open;
        emit OfferOpened(seatId, offerId, msg.sender, seat.price);
    }

    function cancelOffer(bytes32 seatId) external {
        Seat storage seat = _seat(seatId);
        if (msg.sender != seat.holder) revert NotHolder();
        if (seat.offerStatus != OfferStatus.Open) revert OfferNotOpen();

        seat.offerStatus = OfferStatus.Cancelled;
        emit OfferCancelled(seatId, seat.offerId);
    }

    function buySeat(bytes32 seatId, uint64 expectedOfferId) external nonReentrant {
        _requireBeforeDeadline();
        Seat storage seat = _seat(seatId);
        if (expectedOfferId != seat.offerId) revert StaleOffer();
        if (seat.offerStatus != OfferStatus.Open) revert OfferNotOpen();
        if (msg.sender == seat.holder) revert CannotBuyOwnSeat();

        address seller = seat.seller;
        uint256 price = seat.price;

        // Effects precede the external token call; any token failure reverts all effects.
        seat.holder = msg.sender;
        seat.offerStatus = OfferStatus.Sold;
        paymentToken.safeTransferFrom(msg.sender, seller, price);
        emit SeatTransferred(seatId, expectedOfferId, seller, msg.sender, price);
    }

    function getSeat(bytes32 seatId) external view returns (Seat memory) {
        Seat memory seat = _seats[seatId];
        if (seat.holder == address(0)) revert SeatNotFound();
        return seat;
    }

    function _seat(bytes32 seatId) private view returns (Seat storage seat) {
        seat = _seats[seatId];
        if (seat.holder == address(0)) revert SeatNotFound();
    }

    function _requireBeforeDeadline() private view {
        if (block.timestamp >= transferDeadline) revert TransferClosed();
    }
}
