# Spec Delta

## Purpose

Lets the user record bank fixed deposits by hand and have the tracker work out what each is worth today and when it matures, since no feed exists for them.

## ADDED Requirements

### Requirement: Record a fixed deposit
The system SHALL let the user add a fixed deposit with a bank name, principal in rupees, annual interest rate, start date, maturity date and interest type. The interest type SHALL be either compounding (monthly, quarterly, half-yearly or yearly) or paid out. An optional label MAY be given.

#### Scenario: Valid deposit added
- **WHEN** the user submits a deposit with all required fields valid
- **THEN** the deposit is saved and appears in the FD list

#### Scenario: Maturity date not after start date
- **WHEN** the user submits a deposit whose maturity date is on or before its start date
- **THEN** the deposit is not saved
- **AND** the system explains that maturity must be after the start date

#### Scenario: Non-positive principal or negative rate
- **WHEN** the user submits a deposit with a principal of zero or less, or a negative rate
- **THEN** the deposit is not saved
- **AND** the system identifies the invalid field

### Requirement: Edit and delete a fixed deposit
The system SHALL let the user change any field of a recorded deposit or delete the deposit. Edits SHALL be validated by the same rules as a new deposit.

#### Scenario: Rate corrected
- **WHEN** the user changes a deposit's interest rate and saves
- **THEN** the deposit's current value is recomputed with the new rate

#### Scenario: Deposit deleted
- **WHEN** the user deletes a deposit and confirms
- **THEN** it no longer appears in the FD list or in net worth

### Requirement: Compute accrued value
The system SHALL compute each deposit's current value from its own terms, with no external data. For a compounding deposit the value SHALL be the principal grown at the annual rate, compounded at the chosen frequency, for the time elapsed since the start date. For a paid-out deposit the value SHALL equal the principal.

#### Scenario: Quarterly compounding after one year
- **WHEN** a deposit of Rs 1,00,000 at 8% a year compounded quarterly has run exactly one year
- **THEN** its current value is Rs 1,08,243.22

#### Scenario: Interest paid out
- **WHEN** a deposit's interest type is paid out
- **THEN** its current value equals its principal at every date

#### Scenario: Start date in the future
- **WHEN** a deposit's start date is after today
- **THEN** its current value equals its principal

### Requirement: Maturity handling
The system SHALL compute each deposit's maturity value and the number of days until maturity. Once the maturity date has passed, the value SHALL stop growing at the maturity value and the deposit SHALL be marked as matured until the user edits or deletes it.

#### Scenario: Deposit not yet matured
- **WHEN** today is before a deposit's maturity date
- **THEN** the system reports its maturity value and the days remaining

#### Scenario: Deposit past maturity
- **WHEN** today is after a deposit's maturity date
- **THEN** its current value equals its maturity value
- **AND** it is marked as matured

### Requirement: Fixed deposits persist locally
The system SHALL keep recorded deposits on the local machine across restarts, independently of whether any broker source is connected.

#### Scenario: App restarted
- **WHEN** the app is stopped and started again
- **THEN** all previously recorded deposits are present with the same terms

#### Scenario: No source connected
- **WHEN** neither Zerodha nor Tickertape is connected
- **THEN** deposits can still be added, viewed and valued
