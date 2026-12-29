#ifndef AIUEOS_TLS13_H
#define AIUEOS_TLS13_H

#include <stdint.h>

#define AIUEOS_SHA256_WS_MIN 512u
#define AIUEOS_X25519_WS_MIN 646u
#define AIUEOS_ECDSA_P256_WS_MIN 2048u
#define AIUEOS_TLS13_MAX_TRUST_ANCHORS 4u
#define AIUEOS_TLS13_MAX_CHAIN_DEPTH 4u

/* TLS 1.3 record layer + key schedule for one ClientHello → Finished →
   HTTP GET. Mechanism: AES-GCM, HKDF, X25519 (Kotoba), SHA-256 (Kotoba).
   CID admission is not here. */
int aiueos_tls13_configure(const char *host,
                           const uint8_t *request, uint32_t request_len,
                           const uint8_t client_random[32],
                           const uint8_t ephemeral_scalar[32]);
void aiueos_tls13_clear_trust_anchors(void);
int aiueos_tls13_add_trust_anchor_der(const uint8_t *cert_der, uint32_t cert_len);
int aiueos_tls13_set_spki_pin(const uint8_t spki_sha256[32]);
void aiueos_tls13_clear_spki_pin(void);
void aiueos_tls13_set_current_time(uint64_t unix_seconds);
int aiueos_tls13_verify_cert_message(const uint8_t *hs, uint32_t n);
int aiueos_tls13_match_hostname_san(const uint8_t *cert_der, uint32_t cert_len,
                                    const char *host);
int aiueos_tls13_ecdsa_verify_checked(const uint8_t *sig, uint64_t sig_len,
                                      const uint8_t *digest, uint64_t digest_len,
                                      const uint8_t *pub, uint64_t pub_len,
                                      uint8_t *ws, uint64_t ws_len);
void aiueos_tls13_reset(void);
int aiueos_tls13_clienthello(uint8_t *out, uint32_t *len);
int aiueos_tls13_feed(const uint8_t *data, uint32_t len);
int aiueos_tls13_saw_record(void);
uint8_t aiueos_tls13_first_record_type(void);
int aiueos_tls13_handshake_ready(void);
int aiueos_tls13_take_finished(uint8_t *out, uint32_t *len);
int aiueos_tls13_take_http(uint8_t *out, uint32_t *len);
uint32_t aiueos_tls13_app_len(void);
const uint8_t *aiueos_tls13_app(void);
int aiueos_tls13_aes_selftest(void);
int aiueos_tls13_hmac_selftest(void);
int aiueos_tls13_ecdsa_selftest(void);
int aiueos_tls13_record_selftest(void);
int aiueos_tls13_run_certverify(void);
int aiueos_tls13_certverify_ok(void);
uint16_t aiueos_tls13_certverify_scheme(void);
uint32_t aiueos_tls13_stage(void);
uint32_t aiueos_tls13_rx_buffered(void);
uint8_t aiueos_tls13_last_record_type(void);
uint8_t aiueos_tls13_last_inner_type(void);
int aiueos_tls13_failed(void);
uint32_t aiueos_tls13_nst_count(void);
uint8_t aiueos_tls13_alert_level(void);
uint8_t aiueos_tls13_alert_desc(void);

#endif
