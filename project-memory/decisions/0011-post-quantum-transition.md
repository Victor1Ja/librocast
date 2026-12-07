---
title: ADR 0011 — Mandatory transition to post-quantum cryptography
last_reviewed: 2026-12-07
description: Mandatory — move all encryption, signatures and TLS to post-quantum algorithms (ML-KEM, ML-DSA).
topics: [decisions, security, cryptography, post-quantum]
status: Accepted
date: 2026-12-07
---

# ADR 0011 — Mandatory transition to post-quantum cryptography

> **Important notice.** This project must move to post-quantum cryptography. Every change that encrypts, signs or transmits data follows the rules below; if a plan or a PR contradicts them, stop and raise it.

## Context

A large enough quantum computer will break classical public-key cryptography: RSA,
Diffie-Hellman and elliptic curves (ECDH, ECDSA, Ed25519, X25519). The risk exists today: an
attacker can record encrypted traffic now and decrypt it once that machine exists ("harvest now,
decrypt later").

NIST published the post-quantum standards in August 2024: FIPS 203 (ML-KEM, key exchange),
FIPS 204 (ML-DSA, signatures) and FIPS 205 (SLH-DSA, hash-based signatures). Its timeline
(NIST IR 8547) deprecates RSA and elliptic curves in 2030 and disallows them in 2035.

## Rules

1. **Key exchange and TLS (now).** Use the hybrid `X25519MLKEM768` in every TLS connection we
   control: runtimes with OpenSSL 3.5 or later (Node.js 24 or later), servers, proxies and
   database connections. Traffic through Cloudflare and modern browsers already negotiates it.
2. **New code.** Do not introduce RSA, ECDH or X25519 alone to encrypt data or agree on keys. If
   public-key encryption is needed, use ML-KEM in hybrid mode.
3. **Stored data encrypted with RSA or elliptic curves.** High priority: redesign with hybrid
   ML-KEM and re-encrypt.
4. **Signatures (JWT, webhooks, tokens, packages).** Not urgent, since they cannot be forged
   after the fact, but inventory them now and move them to ML-DSA (or a hybrid scheme) before
   2030, once libraries are stable.
5. **Symmetric crypto and hashes.** AES-256, ChaCha20, SHA-256/384, HMAC, bcrypt and argon2 stay
   valid; no change needed.
6. **Providers.** When choosing or renewing an external service, prefer ones that already offer
   post-quantum TLS.

## To do

- [ ] Inventory where public-key cryptography is used (TLS, JWT, webhooks, data encryption,
      SSH, signatures).
- [ ] Upgrade runtimes to versions with ML-KEM (OpenSSL 3.5+, Node.js 24+).
- [ ] Check that our own connections negotiate `X25519MLKEM768`.
- [ ] Plan the move of signatures to ML-DSA before 2030.
