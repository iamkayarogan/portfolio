# Spec Delta

## Purpose

Builds a record of what the portfolio was worth on each day the tracker ran, so net worth can be charted over time without importing past transactions.

## ADDED Requirements

### Requirement: Keep one snapshot per day
The system SHALL keep at most one valuation snapshot per calendar day in India time. Each snapshot SHALL hold net worth, invested amount, and the value of each asset type on that day. Whenever the portfolio is valued, the snapshot for the current day SHALL be created or replaced with the latest figures.

#### Scenario: First valuation of the day
- **WHEN** the portfolio is valued and no snapshot exists for today
- **THEN** a snapshot for today is created

#### Scenario: Later valuation the same day
- **WHEN** the portfolio is valued again on a day that already has a snapshot
- **THEN** that day's snapshot is replaced
- **AND** there is still exactly one snapshot for the day

#### Scenario: Day rolls over
- **WHEN** the app keeps running past midnight India time and the portfolio is valued
- **THEN** a new snapshot is created for the new day and the previous day's snapshot is left unchanged

### Requirement: Do not record incomplete valuations
The system SHALL NOT create or replace a snapshot from a valuation that is flagged as incomplete or that used last known holdings from a source in a failed or signed-out state.

#### Scenario: Source signed out
- **WHEN** the portfolio is valued while a previously connected source needs sign-in
- **THEN** no snapshot is written for that valuation
- **AND** any existing snapshot for the day is kept

#### Scenario: Signed-out source that held nothing
- **WHEN** a source needs sign-in and its last successful sync returned no holdings
- **THEN** the day's snapshot is still written

#### Scenario: Unpriced holding
- **WHEN** the portfolio is valued while a holding is unpriced
- **THEN** no snapshot is written for that valuation

### Requirement: No backfilling of missed days
The system SHALL NOT fabricate snapshots for days on which it recorded none. Missing days SHALL remain absent from the history.

#### Scenario: App not run for three days
- **WHEN** the app is started after three days without running
- **THEN** the history contains no snapshots for those three days

### Requirement: Serve net worth over time
The system SHALL provide the series of daily snapshots for a requested period: one month, three months, one year, or all recorded history.

#### Scenario: Three-month period requested
- **WHEN** history is requested for three months
- **THEN** the snapshots from the last three months are returned in date order

#### Scenario: No history yet
- **WHEN** history is requested before any snapshot exists
- **THEN** an empty series is returned

### Requirement: History persists locally
The system SHALL keep snapshots on the local machine across restarts and SHALL retain them when a source is disconnected.

#### Scenario: Source disconnected
- **WHEN** the user disconnects a source
- **THEN** snapshots recorded before the disconnection are unchanged
