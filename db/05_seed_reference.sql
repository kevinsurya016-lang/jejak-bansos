-- =============================================================================
-- 05_seed_reference.sql — Data referensi statis (bukan data pengguna)
-- Kota Malang: 5 kecamatan / 57 kelurahan. Kode wilayah di bawah memakai format
-- internal 3573.KK.NN; WAJIB diverifikasi/dipetakan ke kode resmi Kemendagri
-- (Permendagri 72/2019) sebelum integrasi dengan sistem eksternal.
-- =============================================================================

INSERT INTO kecamatan(kode, nama) VALUES
  ('3573.01','Kedungkandang'), ('3573.02','Sukun'), ('3573.03','Klojen'),
  ('3573.04','Blimbing'), ('3573.05','Lowokwaru');

INSERT INTO kelurahan(kecamatan_id, kode, nama)
SELECT k.id, k.kode || '.' || lpad((row_number() OVER (PARTITION BY k.id ORDER BY x.nama))::text, 2, '0'), x.nama
FROM (VALUES
 ('3573.01','Arjowinangun'),('3573.01','Bumiayu'),('3573.01','Buring'),('3573.01','Cemorokandang'),
 ('3573.01','Kedungkandang'),('3573.01','Kotalama'),('3573.01','Lesanpuro'),('3573.01','Madyopuro'),
 ('3573.01','Mergosono'),('3573.01','Sawojajar'),('3573.01','Tlogowaru'),('3573.01','Wonokoyo'),
 ('3573.02','Bandulan'),('3573.02','Bakalan Krajan'),('3573.02','Bandungrejosari'),('3573.02','Ciptomulyo'),
 ('3573.02','Gadang'),('3573.02','Karangbesuki'),('3573.02','Kebonsari'),('3573.02','Mulyorejo'),
 ('3573.02','Pisang Candi'),('3573.02','Sukun'),('3573.02','Tanjungrejo'),
 ('3573.03','Bareng'),('3573.03','Gadingasri'),('3573.03','Kasin'),('3573.03','Kauman'),
 ('3573.03','Kidul Dalem'),('3573.03','Klojen'),('3573.03','Oro-oro Dowo'),('3573.03','Penanggungan'),
 ('3573.03','Rampal Celaket'),('3573.03','Samaan'),('3573.03','Sukoharjo'),
 ('3573.04','Arjosari'),('3573.04','Balearjosari'),('3573.04','Blimbing'),('3573.04','Bunulrejo'),
 ('3573.04','Jodipan'),('3573.04','Kesatrian'),('3573.04','Pandanwangi'),('3573.04','Polehan'),
 ('3573.04','Polowijen'),('3573.04','Purwantoro'),('3573.04','Purwodadi'),
 ('3573.05','Dinoyo'),('3573.05','Jatimulyo'),('3573.05','Ketawanggede'),('3573.05','Lowokwaru'),
 ('3573.05','Merjosari'),('3573.05','Mojolangu'),('3573.05','Sumbersari'),('3573.05','Tasikmadu'),
 ('3573.05','Tlogomas'),('3573.05','Tulusrejo'),('3573.05','Tunggulwulung'),('3573.05','Tunjungsekar')
) AS x(kec_kode, nama)
JOIN kecamatan k ON k.kode = x.kec_kode;

INSERT INTO program_bansos(kode, nama, nilai_default) VALUES
  ('PKH',    'Program Keluarga Harapan (PKH)',            3000000),
  ('BPNT',   'Bantuan Pangan Non-Tunai (BPNT)',           2400000),
  ('BLT-KEL','Bantuan Langsung Tunai Kelurahan',          3600000),
  ('ATENSI', 'ATENSI Rehabilitasi Sosial (nilai besar)', 12000000);

-- Matriks eksklusi (keputusan Q2): PKH tidak boleh digabung BLT Kelurahan.
INSERT INTO program_exclusion(program_a, program_b)
SELECT LEAST(a.id,b.id), GREATEST(a.id,b.id) FROM program_bansos a, program_bansos b
 WHERE a.kode = 'PKH' AND b.kode = 'BLT-KEL';

INSERT INTO system_config(key, value) VALUES ('threshold_4eyes', '10000000');
