import { describe, expect, test } from 'vitest';
import { tidy } from '../src/data/nameCase';
import { nameEn } from '../src/data/models';

// Ported from NameCaseTest.kt.
const t = tidy;

describe('NameCase', () => {
  test('capitals become mixed case', () => {
    expect(t('HILL ROAD')).toBe('Hill Road');
    expect(t('SHEK TONG TSUI UC COMPLEX')).toBe('Shek Tong Tsui UC Complex');
    expect(t('HUNG HOM STATION')).toBe('Hung Hom Station');
    expect(t("QUEEN'S ROAD WEST")).toBe("Queen's Road West");
    expect(t('DES VOEUX RD CENTRAL')).toBe('Des Voeux Rd Central');
    expect(t('DR SUN YAT-SEN MUSEUM')).toBe('Dr Sun Yat-Sen Museum');
  });

  test('abbreviations and brands stay', () => {
    expect(t('TUEN MUN ROAD BBI (KOWLOON BOUND)')).toBe('Tuen Mun Road BBI (Kowloon Bound)');
    expect(t('T.K.O. INDUSTRIAL EST. BUS TERMINUS')).toBe('T.K.O. Industrial Est. Bus Terminus');
    expect(t('HK & KLN CHIU CHOW SCHOOL, SAI YEE ST')).toBe('HK & KLN Chiu Chow School, Sai Yee St');
    expect(t('YOHO MALL II')).toBe('YOHO Mall II');
    expect(t('FANLING STATION (CIR.) [PM]')).toBe('Fanling Station (Cir.) [PM]');
    expect(t('NAM CHEONG STATION (V WALK)')).toBe('Nam Cheong Station (V Walk)');
    expect(t('JAO TSUNG-I ACADEMY')).toBe('Jao Tsung-I Academy');
    expect(t('SHUI CHUEN O B/T')).toBe('Shui Chuen O B/T');
  });

  test('small words and Cantonese names', () => {
    expect(t('THE HK SOC. FOR THE BLIND')).toBe('The HK Soc. for the Blind');
    expect(t('VILLA BY THE PARK')).toBe('Villa by the Park');
    expect(t('MA ON SHAN PLAZA')).toBe('Ma On Shan Plaza');
    expect(t('TSEUNG KWAN O STATION')).toBe('Tseung Kwan O Station');
    expect(t('TO KWA WAN')).toBe('To Kwa Wan');
    expect(t('TSUEN WAN (THE MALL)')).toBe('Tsuen Wan (The Mall)');
    expect(t('1ST STREET')).toBe('1st Street');
    expect(t('ARGYLE STREET, THE ASTRID')).toBe('Argyle Street, The Astrid');
    expect(t('EMSD HEADQUARTERS')).toBe('EMSD Headquarters');
  });

  test('mixed case is left alone', () => {
    expect(t('LOHAS Park')).toBe('LOHAS Park');
    expect(t('Kai Tak -AIRSIDE (via Sung Wong Toi Station)')).toBe('Kai Tak -AIRSIDE (via Sung Wong Toi Station)');
    expect(t('KWUN TONG (apm)')).toBe('Kwun Tong (apm)');
    expect(t('CHEUNG SHA WAN (HOI TAT ESTATE)(Circular)')).toBe('Cheung Sha Wan (Hoi Tat Estate)(Circular)');
    expect(t('')).toBe('');
  });

  test('saved names read tidied and save as given', () => {
    const n = JSON.parse('{"en":"HILL ROAD","tc":"山道"}');
    expect(nameEn(n)).toBe('Hill Road');
    expect(JSON.stringify(n)).toBe('{"en":"HILL ROAD","tc":"山道"}');
  });
});
