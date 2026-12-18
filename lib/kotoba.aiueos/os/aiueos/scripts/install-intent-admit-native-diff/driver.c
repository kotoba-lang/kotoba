/* install-intent-admit built on amu's native object route (KOTOBA-1047)
   against the committed kotoba-compiler/1 object AND an independent C SHA-256
   reference oracle. On all clauses 0 (flags=0,2), 1..7, 9 and null traps,
   old.o and new.o are compared byte-for-byte on return value, trap, and all
   864 bytes (832 image + 16 guard bytes each side). On flags=3 (serial digest
   verification), the legacy kotoba-compiler/1 object was built with fuel=1024
   and traps on every call; new.o is verified against the independent C SHA-256
   oracle on both clause 0 (match) and clause 8 (mismatch), including trailing
   space trimming and all-space serials, comparing verdict, 32-byte digest at
   scratch+0, and guard bytes. */
#include "diff.h"
extern int64_t kotoba_aiueos_install_intent_admit(int64_t, int64_t);
extern int64_t kotoba_aiueos_install_intent_admit_native(int64_t, int64_t);
static uint8_t b0[864], b1[864], b2[864];
static unsigned n_serial_checked, n_old_fuel_traps;

/* Independent freestanding C SHA-256 reference for flags=3 verification */
static uint32_t rotr32(uint32_t x, unsigned n) { return (x >> n) | (x << (32 - n)); }
static void ref_sha256(const uint8_t *msg, unsigned len, uint8_t out[32]) {
  static const uint32_t K[64] = {
    0x428a2f98u,0x71374491u,0xb5c0fbcfu,0xe9b5dba5u,0x3956c25bu,0x59f111f1u,0x923f82a4u,0xab1c5ed5u,
    0xd807aa98u,0x12835b01u,0x243185beu,0x550c7dc3u,0x72be5d74u,0x80deb1feu,0x9bdc06a7u,0xc19bf174u,
    0xe49b69c1u,0xefbe4786u,0x0fc19dc6u,0x240ca1ccu,0x2de92c6fu,0x4a7484aau,0x5cb0a9dcu,0x76f988dau,
    0x983e5152u,0xa831c66du,0xb00327c8u,0xbf597fc7u,0xc6e00bf3u,0xd5a79147u,0x06ca6351u,0x14292967u,
    0x27b70a85u,0x2e1b2138u,0x4d2c6dfcu,0x53380d13u,0x650a7354u,0x766a0abbu,0x81c2c92eu,0x92722c85u,
    0xa2bfe8a1u,0xa81a664bu,0xc24b8b70u,0xc76c51a3u,0xd192e819u,0xd6990624u,0xf40e3585u,0x106aa070u,
    0x19a4c116u,0x1e376c08u,0x2748774cu,0x34b0bcb5u,0x391c0cb3u,0x4ed8aa4au,0x5b9cca4fu,0x682e6ff3u,
    0x748f82eeu,0x78a5636fu,0x84c87814u,0x8cc70208u,0x90befffau,0xa4506cebu,0xbef9a3f7u,0xc67178f2u
  };
  uint32_t H[8] = {
    0x6a09e667u,0xbb67ae85u,0x3c6ef372u,0xa54ff53au,
    0x510e527fu,0x9b05688cu,0x1f83d9abu,0x5be0cd19u
  };
  uint8_t blk[128];
  unsigned blocks = (len + 72) / 64;
  for (unsigned i = 0; i < blocks * 64; i++) blk[i] = 0;
  for (unsigned i = 0; i < len; i++) blk[i] = msg[i];
  blk[len] = 0x80;
  uint64_t bits = (uint64_t)len * 8ull;
  for (int i = 0; i < 8; i++) blk[blocks * 64 - 8 + i] = (uint8_t)(bits >> (56 - 8 * i));
  for (unsigned bi = 0; bi < blocks; bi++) {
    uint32_t W[64];
    for (int i = 0; i < 16; i++) {
      unsigned o = bi * 64 + (unsigned)i * 4;
      W[i] = ((uint32_t)blk[o] << 24) | ((uint32_t)blk[o+1] << 16) | ((uint32_t)blk[o+2] << 8) | blk[o+3];
    }
    for (int i = 16; i < 64; i++) {
      uint32_t s0 = rotr32(W[i-15], 7) ^ rotr32(W[i-15], 18) ^ (W[i-15] >> 3);
      uint32_t s1 = rotr32(W[i-2], 17) ^ rotr32(W[i-2], 19) ^ (W[i-2] >> 10);
      W[i] = W[i-16] + s0 + W[i-7] + s1;
    }
    uint32_t a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
    for (int i = 0; i < 64; i++) {
      uint32_t S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      uint32_t ch = (e & f) ^ ((~e) & g);
      uint32_t t1 = h + S1 + ch + K[i] + W[i];
      uint32_t S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
      uint32_t t2 = S0 + maj;
      h=g; g=f; f=e; e=d+t1; d=c; c=b; b=a; a=t1+t2;
    }
    H[0]+=a; H[1]+=b; H[2]+=c; H[3]+=d; H[4]+=e; H[5]+=f; H[6]+=g; H[7]+=h;
  }
  for (int i = 0; i < 8; i++) {
    out[i*4] = (uint8_t)(H[i] >> 24); out[i*4+1] = (uint8_t)(H[i] >> 16);
    out[i*4+2] = (uint8_t)(H[i] >> 8); out[i*4+3] = (uint8_t)H[i];
  }
}

static void put64(uint8_t *p, int at, uint64_t v) {
  for (int i = 0; i < 8; i++) p[at + i] = (uint8_t)(v >> (8 * i));
}
static void put_slot(uint8_t *p, int at, int cap, const char *s, int n) {
  put64(p, at, (uint64_t)n);
  for (int i = 0; i < cap; i++) p[at + 8 + i] = (i < n) ? (uint8_t)s[i] : 0;
}
static void make_base(uint8_t *p) {
  for (int i = 0; i < 864; i++) p[i] = 0;
  for (int i = 0; i < 16; i++) { p[i] = 0x5a; p[848 + i] = 0xa5; }
  uint8_t *img = p + 16;
  put64(img, 0, 2000000000000ull);
  put64(img, 8, 1700000000000ull);
  for (int i = 0; i < 32; i++) img[16 + i] = img[48 + i] = (uint8_t)(i * 7 + 3);
  put_slot(img, 80, 48, "Samsung 990", 11);
  put_slot(img, 136, 48, "NVMe SAMSUNG 990 PRO 2TB", 24);
  put_slot(img, 192, 16, "nvme", 4);
  put_slot(img, 216, 16, "NVMe", 4);
  put64(img, 240, 2000000000000ull);
  put64(img, 248, 1000000000000ull);
  put64(img, 256, 4000000000000ull);
  put64(img, 264, 0ull);
  static const char salt[] = "0123456789abcdef:";
  for (int i = 0; i < 17; i++) img[304 + i] = (uint8_t)salt[i];
  static const char ser[] = "SN-AIUEOS-001";
  for (int i = 0; i < 64; i++) img[304 + 17 + i] = (i < 13) ? (uint8_t)ser[i] : (uint8_t)' ';
}
static void check_case(const uint8_t *buf, int64_t len, int null_p, int serial_oracle) {
  for (int i = 0; i < 864; i++) b1[i] = b2[i] = buf[i];
  int64_t a = null_p ? 0 : (int64_t)(uintptr_t)(b1 + 16);
  int64_t b = null_p ? 0 : (int64_t)(uintptr_t)(b2 + 16);
  int64_t r1 = guarded_call((void *)kotoba_aiueos_install_intent_admit, a, len, 0, 0, 0);
  int t1 = (int)guard_trapped;
  int64_t r2 = guarded_call((void *)kotoba_aiueos_install_intent_admit_native, b, len, 0, 0, 0);
  int t2 = (int)guard_trapped;
  int eq = 1;
  if (serial_oracle) {
    /* Legacy object was built with fuel=1024 and traps on serial hashing.
       Verify new.o against independent C SHA-256 reference. */
    if (t1) n_old_fuel_traps++;
    unsigned trimmed = 64;
    while (trimmed > 0 && buf[16 + 304 + 17 + trimmed - 1] == ' ') trimmed--;
    uint8_t expected_digest[32];
    ref_sha256(buf + 16 + 304, 17 + trimmed, expected_digest);
    int mismatch = 0;
    for (int i = 0; i < 32; i++) if (expected_digest[i] != buf[16 + 272 + i]) mismatch = 1;
    int64_t exp_r = mismatch ? 8 : 0;
    if (t2 != 0 || r2 != exp_r) eq = 0;
    for (int i = 0; i < 32; i++) if (b2[16 + 400 + i] != expected_digest[i]) eq = 0;
    for (int i = 0; i < 16; i++) if (b2[i] != buf[i] || b2[848 + i] != buf[848 + i]) eq = 0;
    for (int i = 0; i < 400; i++) if (b2[16 + i] != buf[16 + i]) eq = 0;
    n_serial_checked++;
    n_all++; if (r2 == 0) n_nz++;
  } else {
    eq = (r1 == r2 && t1 == t2);
    for (int i = 0; i < 864; i++) if (b1[i] != b2[i]) eq = 0;
    n_all++; if (t1) n_trap++; else if (r1 == 0) n_nz++;
  }
  if (!eq && n_bad++ < 10) {
    puts_("DIFF "); hex((uint64_t)len, 4); hex((uint64_t)serial_oracle, 1);
    hex((uint64_t)r1, 16); hex((uint64_t)t1, 1); hex((uint64_t)r2, 16); hex((uint64_t)t2, 1); putc_('\n');
  }
}
void test_main(void) {
  guard_init(); puts_("IIADIFF\n");
  static const int64_t lens[] = {-1, 0, 831, 832, 833, 1024};
  for (unsigned i = 0; i < 6; i++) { make_base(b0); check_case(b0, lens[i], 0, 0); }
  make_base(b0); check_case(b0, 832, 1, 0);
  make_base(b0); check_case(b0, 831, 1, 0);
  /* Serial-digest oracle checks (mismatch, match, all-spaces empty serial) */
  uint8_t real_digest[32], empty_digest[32];
  make_base(b0);
  ref_sha256(b0 + 16 + 304, 17 + 13, real_digest);
  put64(b0 + 16, 264, 3ull); check_case(b0, 832, 0, 1);
  for (int i = 0; i < 32; i++) b0[16 + 272 + i] = real_digest[i];
  check_case(b0, 832, 0, 1);
  make_base(b0); put64(b0 + 16, 264, 3ull);
  for (int i = 0; i < 64; i++) b0[16 + 304 + 17 + i] = ' ';
  ref_sha256(b0 + 16 + 304, 17, empty_digest);
  check_case(b0, 832, 0, 1);
  for (int i = 0; i < 32; i++) b0[16 + 272 + i] = empty_digest[i];
  check_case(b0, 832, 0, 1);
  for (unsigned k = 0; k < 500; k++) {
    make_base(b0);
    uint8_t *img = b0 + 16;
    unsigned m = k % 16;
    int ser = 0;
    if (m == 1) { put64(img, 0, 1000ull); put64(img, 8, 1001ull); }
    else if (m == 2) img[16 + (rnd() % 32)] ^= 1;
    else if (m == 3) put64(img, 80, 0ull);
    else if (m == 4) put_slot(img, 80, 48, "WD BLACK", 8);
    else if (m == 5) put64(img, 240, 999999999999ull);
    else if (m == 6) put64(img, 240, 4000000000001ull);
    else if (m == 7) put64(img, 216, 0ull);
    else if (m == 8) put_slot(img, 216, 16, "sata", 4);
    else if (m == 9) put64(img, 264, 1ull);
    else if (m == 10) put64(img, 264, 2ull);
    else if (m == 11) {
      ser = 1;
      put64(img, 264, 3ull);
      unsigned slen = (unsigned)(rnd() % 65);
      for (unsigned i = 0; i < 64; i++) img[304 + 17 + i] = (i < slen) ? (uint8_t)(33 + rnd() % 90) : (uint8_t)' ';
      uint8_t d[32]; ref_sha256(img + 304, 17 + slen, d);
      for (int i = 0; i < 32; i++) img[272 + i] = d[i];
      if (k & 1) img[272 + (rnd() % 32)] ^= 1;
    } else if (m == 12) {
      ser = 1;
      put64(img, 264, 3ull);
      for (int i = 0; i < 32; i++) img[272 + i] = real_digest[i];
      if (k & 1) img[272 + (rnd() % 32)] ^= 1;
    } else if (m == 13) {
      for (int i = 0; i < 11; i++) if ((rnd() & 1) && img[88 + i] >= 'a' && img[88 + i] <= 'z') img[88 + i] -= 32;
      for (int i = 0; i < 4; i++) if ((rnd() & 1) && img[200 + i] >= 'a' && img[200 + i] <= 'z') img[200 + i] -= 32;
    } else if (m == 14) {
      put64(img, 0, 1700000000000ull);
      put64(img, 240, (k & 1) ? 1000000000000ull : 4000000000000ull);
    }
    check_case(b0, 832, 0, ser);
  }
  puts_("SERIAL-ORACLE "); hex(n_serial_checked, 4); puts_("OLD-FUEL-TRAPS "); hex(n_old_fuel_traps, 4); putc_('\n');
  report();
}
