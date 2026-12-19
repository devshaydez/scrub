# mock-rails (test only, not a live rail)

Local rail-selection stub used in unit tests and the first demo route.
Moves no funds, sends no Axelar or LayerZero messages, and is never part of
the settlement claim. Real rails: Circle CCTP settles; Axelar and LayerZero
adapters dispatch audit-trail messages (see README extras).
