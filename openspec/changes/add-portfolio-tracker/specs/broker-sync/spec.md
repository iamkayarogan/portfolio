# Spec Delta

## Purpose

Keeps the tracker's record of market holdings current by reading them from the Zerodha, INDmoney and Groww MCP servers as a read-only client, without any AI model in the loop.

## ADDED Requirements

### Requirement: Connect to each source through browser sign-in
The system SHALL let the user connect Zerodha, INDmoney and Groww independently, each through that provider's own browser sign-in. The system SHALL NOT ask for, receive or store the user's provider password or one-time codes.

#### Scenario: First connection to a source
- **WHEN** the user chooses to connect a source that has never been connected
- **THEN** the system opens that provider's sign-in page in the browser
- **AND** after the user completes sign-in, the source is shown as connected

#### Scenario: Sign-in is abandoned or refused
- **WHEN** the user closes the sign-in page or the provider refuses the sign-in
- **THEN** the source remains disconnected
- **AND** the system shows that the connection did not complete and offers to try again

#### Scenario: One source connected, the others not
- **WHEN** only one of the sources is connected
- **THEN** the system syncs and displays that source's holdings
- **AND** shows the other sources as not connected

#### Scenario: Provider with its own return address
- **WHEN** a provider returns the browser only to an address of its own choosing, as Groww does
- **THEN** the system listens at that address on the local machine only while the sign-in is under way

### Requirement: Sources are read-only
The system SHALL only read holdings and market data from a source. It SHALL NOT place, modify or cancel an order, or change anything in the user's account, under any circumstances. Where a provider offers separate permissions, the system SHALL request only those needed to read portfolio and market data.

#### Scenario: INDmoney permissions requested
- **WHEN** the system starts a INDmoney sign-in
- **THEN** it requests permission to read portfolio and market data only
- **AND** it does not request permission to write or trade

#### Scenario: Operation outside the read allowlist
- **WHEN** any part of the system attempts to invoke a source operation that is not on the approved list of read operations
- **THEN** the system refuses the call without contacting the source
- **AND** records the refusal in its log

### Requirement: No AI model involvement
The system SHALL communicate with each source directly as a program. It SHALL NOT send holdings, prices, credentials or any other data to an AI model or assistant service.

#### Scenario: Sync runs with no model configured
- **WHEN** the system syncs holdings on a machine with no AI model, API key or assistant configured
- **THEN** the sync completes normally

### Requirement: Credentials stay on the local machine
The system SHALL store sign-in tokens only on the local machine, outside version control, readable only by the user's account. It SHALL send a token only to the provider that issued it, and SHALL NOT write tokens to logs or show them on screen.

#### Scenario: Tokens are kept out of the repository
- **WHEN** a source is connected and the project folder is inspected
- **THEN** no token appears in any file tracked or trackable by git

#### Scenario: Tokens are absent from logs
- **WHEN** a sync succeeds or fails
- **THEN** the log entries for it contain no token value

### Requirement: Sync holdings from connected sources
The system SHALL fetch current holdings from each connected source when the app starts, right after a source is connected, on a regular interval while the app runs, and when the user asks for a refresh. For each holding it SHALL record the instrument, quantity, average buy price, currency and which source it came from.

#### Scenario: Zerodha holdings synced
- **WHEN** a sync runs with Zerodha connected
- **THEN** the system records the user's Indian stocks, ETFs and mutual funds held at Zerodha

#### Scenario: INDmoney holdings synced
- **WHEN** a sync runs with INDmoney connected
- **THEN** the system records the user's US holdings with prices in US dollars
- **AND** leaves out anything else INDmoney lists, such as mutual funds held elsewhere

#### Scenario: Groww holdings synced
- **WHEN** a sync runs with Groww connected
- **THEN** the system records the user's Indian stocks and ETFs held at Groww
- **AND** mutual funds held there are not recorded, because Groww's server does not offer them

#### Scenario: Same share at two brokers
- **WHEN** the same share is held at both Zerodha and Groww
- **THEN** each broker's holding is listed and counted separately, at one shared price

#### Scenario: A holding is sold completely
- **WHEN** a sync succeeds and a previously recorded holding is no longer returned by its source
- **THEN** the system removes that holding from current holdings

#### Scenario: Manual refresh
- **WHEN** the user asks for a refresh
- **THEN** the system syncs every connected source immediately

### Requirement: Keep last known holdings when a source fails
The system SHALL keep the last successfully synced holdings for a source when a sync fails or returns an error, and SHALL record the time of the last successful sync per source. A failed sync SHALL NOT clear or alter existing holdings.

#### Scenario: Source is unreachable
- **WHEN** a sync cannot reach a source
- **THEN** the holdings from that source's last successful sync are kept unchanged
- **AND** the source is marked as failing with the time it last succeeded

#### Scenario: One source fails, the other succeeds
- **WHEN** one source fails during a sync and the other succeeds
- **THEN** the successful source's holdings are updated
- **AND** the failing source's holdings are left as they were

### Requirement: Handle expired sessions
The system SHALL renew a session without user action when the provider allows it. When a session cannot be renewed, the system SHALL mark the source as needing sign-in and SHALL NOT repeatedly retry against the provider.

#### Scenario: Session renewed silently
- **WHEN** a source's session has expired and the provider allows renewal
- **THEN** the system renews it and the sync proceeds without prompting the user

#### Scenario: Session cannot be renewed
- **WHEN** a source's session has expired and cannot be renewed
- **THEN** the source is marked as needing sign-in
- **AND** the system stops calling that source until the user signs in again

### Requirement: Respect source limits
The system SHALL back off when a source signals that requests are too frequent, and SHALL NOT contact a source more often than its configured interval.

#### Scenario: Source asks the client to slow down
- **WHEN** a source responds that requests are too frequent
- **THEN** the system waits before the next request to that source, lengthening the wait on repeated signals

### Requirement: Disconnect a source
The system SHALL let the user disconnect a source, which deletes its stored tokens and its synced holdings.

#### Scenario: User disconnects Zerodha
- **WHEN** the user disconnects Zerodha
- **THEN** the stored Zerodha tokens are deleted
- **AND** Zerodha holdings no longer appear in current holdings
