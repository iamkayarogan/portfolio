# Spec Delta

## Purpose

Turns holdings and fixed deposits into a single rupee valuation: what each item is worth now, total net worth, the day's change, profit and loss, and how the money is allocated.

## ADDED Requirements

### Requirement: Price every market holding
The system SHALL obtain a current price for each synced holding: the latest traded price for stocks and ETFs, and the latest published NAV for mutual funds. Each price SHALL carry the time it was obtained.

#### Scenario: Stock priced during market hours
- **WHEN** prices refresh while the Indian market is open
- **THEN** each Indian stock and ETF holding has a price obtained in that refresh

#### Scenario: Mutual fund priced by NAV
- **WHEN** prices refresh
- **THEN** each mutual fund holding is priced at its most recently published NAV, with that NAV's date

#### Scenario: Published NAV unavailable
- **WHEN** a fund has no NAV from the published list and its broker supplies an undated one
- **THEN** the fund is priced at the broker's NAV, shown as having an unknown date
- **AND** it is left out of the day's change

#### Scenario: Market closed
- **WHEN** prices refresh while a holding's market is closed
- **THEN** the holding is priced at its last closing price

### Requirement: Convert US holdings to rupees
The system SHALL value holdings priced in US dollars in rupees using a current USD/INR rate, and SHALL keep the dollar price and the rate used alongside the rupee value.

#### Scenario: US ETF valued in rupees
- **WHEN** a US ETF holding of 10 units is priced at $50 and the USD/INR rate is 85
- **THEN** its current value is Rs 42,500
- **AND** the dollar price and the rate of 85 are available with it

### Requirement: Compute value and profit and loss per holding
For each holding the system SHALL compute current value (quantity times current price), invested amount (quantity times average buy price), and profit or loss as both a rupee amount and a percentage of invested amount. For a fixed deposit the invested amount SHALL be the principal; the profit SHALL be zero before maturity and the interest earned from the maturity date onward.

#### Scenario: Holding in profit
- **WHEN** a holding of 20 units was bought at an average of Rs 100 and is priced at Rs 125
- **THEN** its value is Rs 2,500, its invested amount Rs 2,000, and its profit Rs 500 (25%)

#### Scenario: Fixed deposit before maturity
- **WHEN** a fixed deposit has not reached its maturity date
- **THEN** its value equals its principal and its profit is Rs 0

#### Scenario: US holding profit and loss
- **WHEN** a US holding's profit and loss is computed
- **THEN** the current value is converted at the current USD/INR rate
- **AND** the invested amount is the rupees actually paid, so the profit or loss includes exchange-rate changes since purchase

#### Scenario: Dollar gain, rupee loss
- **WHEN** 10 units bought at $49 when the rate was 90 are now priced at $50 with a rate of 85
- **THEN** the value is Rs 42,500, the invested amount Rs 44,100, and the loss Rs 1,600

#### Scenario: Rupees paid not known
- **WHEN** the source does not say how many rupees were paid for a US holding
- **THEN** the invested amount is its dollar cost converted at the current USD/INR rate

### Requirement: Compute net worth
The system SHALL compute net worth as the sum of the current rupee value of every market holding and every fixed deposit.

#### Scenario: Mixed portfolio
- **WHEN** Indian holdings are worth Rs 5,00,000, US holdings Rs 2,00,000 and fixed deposits Rs 3,00,000
- **THEN** net worth is Rs 10,00,000

#### Scenario: Empty portfolio
- **WHEN** there are no holdings and no fixed deposits
- **THEN** net worth is Rs 0

### Requirement: Compute the day's change
The system SHALL compute the day's change for each market holding as its current value minus its value at the previous closing price (previous NAV for mutual funds), and for each fixed deposit as zero, except on its maturity date, when it is the interest earned. The portfolio's day change SHALL be the sum, expressed as a rupee amount and as a percentage of the previous value.

#### Scenario: Stock up on the day
- **WHEN** a holding of 10 units closed yesterday at Rs 200 and is now priced at Rs 210
- **THEN** its day change is Rs 100 (5%)

#### Scenario: Mutual fund across days with no NAV
- **WHEN** a fund's latest NAV is for Monday and the one published before it is for the previous Thursday
- **THEN** its day change is measured from Thursday's NAV to Monday's, and both dates are available with it

#### Scenario: Fixed deposit before maturity
- **WHEN** a fixed deposit has not reached its maturity date
- **THEN** it adds nothing to the day's change

#### Scenario: Fixed deposit on its maturity date
- **WHEN** today is a fixed deposit's maturity date
- **THEN** the day's change includes that deposit's maturity value minus its principal

#### Scenario: Previous close unavailable
- **WHEN** no previous closing price is available for a holding
- **THEN** that holding is left out of the day change
- **AND** the day change is flagged as incomplete

### Requirement: Compute allocation
The system SHALL report how net worth is split, as rupee amounts and percentages, along three dimensions: asset type (Indian stock, Indian ETF, mutual fund, US ETF, fixed deposit), geography (India, US) and class (equity, debt, other). Percentages within a dimension SHALL total 100%.

#### Scenario: Allocation by geography
- **WHEN** Indian assets are worth Rs 8,00,000 and US assets Rs 2,00,000
- **THEN** the geography split is India 80% and US 20%

#### Scenario: Default class assignment
- **WHEN** a holding has no class set by the user
- **THEN** fixed deposits are classed as debt and stocks are classed as equity
- **AND** ETFs and mutual funds are classed as equity unless the source identifies them otherwise

### Requirement: User can override a holding's class
The system SHALL let the user set the class (equity, debt or other) of any ETF or mutual fund holding, and SHALL keep that choice across syncs and restarts.

#### Scenario: Gold ETF reclassified
- **WHEN** the user sets a gold ETF's class to other
- **THEN** it is counted under other in the class split
- **AND** remains so after the next sync

### Requirement: Never invent a missing value
When a current price or the USD/INR rate cannot be obtained, the system SHALL use the last value it obtained and mark the affected figures as stale with that value's time. When no value has ever been obtained, the system SHALL report the holding as unpriced, leave it out of totals, and flag the totals as incomplete.

#### Scenario: Price refresh fails
- **WHEN** a price refresh fails for a holding that was priced earlier
- **THEN** the holding keeps its earlier price and is marked stale with that price's time

#### Scenario: Holding never priced
- **WHEN** a newly synced holding has no price available
- **THEN** it is shown as unpriced and excluded from net worth
- **AND** net worth is flagged as incomplete

#### Scenario: Exchange rate unavailable
- **WHEN** the USD/INR rate cannot be refreshed
- **THEN** US holdings are valued at the last rate obtained and marked stale
