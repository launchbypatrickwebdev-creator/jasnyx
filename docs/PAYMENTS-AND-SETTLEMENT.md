# Payments and settlement

## What it does
Provides shared payment-request, provider-registry and financial-event foundations across crypto and planned fiat payment methods.

## How it works
Crypto request/status workflows connect to transaction and settlement domains. Fiat components model currencies, countries, payment categories, provider attempts and reconciliation. A settlement coordinator separates provider-specific operations from the wider transaction lifecycle.

## Components
Crypto payment request/status APIs; asset/network metadata; financial event recording; settlement coordination; fiat provider registry/currency metadata; attempt and reconciliation logic; Flutterwave adapter foundation.

## Implemented
Crypto request/status infrastructure and fiat provider abstractions exist. Bank, Card and Mobile Pay categories and a Flutterwave integration foundation are present.

## Under development / limitations
Flutterwave customer payment execution is disabled. This is not a live fiat payment or payout service. Provider capabilities and country/currency availability must be verified before activation; a registry entry does not mean a rail is operational.
