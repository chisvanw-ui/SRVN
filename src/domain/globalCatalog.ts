import type { Carrier, CurrencyCode, PortMaster, RoleId } from './types';

export interface GlobalPortEntry {
  code: string;
  label: string;
  country: string;
  countryCode: string;
  region: 'VIETNAM' | 'SEA' | 'EAST_ASIA' | 'SOUTH_ASIA' | 'MIDDLE_EAST' | 'EUROPE' | 'AMERICAS' | 'AFRICA' | 'OCEANIA';
  type: 'SEA' | 'TRUCKING';
  aliases: string[];
}

export const GLOBAL_SEAPORTS: GlobalPortEntry[] = [
  // Vietnam Seaports & Major ICDs
  { code: 'VNSGN', label: 'TP.HCM / Cát Lái', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['hcm', 'ho chi minh', 'sai gon', 'saigon', 'cat lai', 'spitc', 'vict', 'sg', 'tan cang'] },
  { code: 'VNCLI', label: 'Cái Mép / Vũng Tàu (TCIT/CMIT/SSIT)', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['cai mep', 'vung tau', 'tcit', 'cmit', 'ssit', 'gemalink', 'ba ria'] },
  { code: 'VNHPH', label: 'Hải Phòng (Lạch Huyện / Đình Vũ)', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['hph', 'hai phong', 'haiphong', 'hp', 'lach huyen', 'dinh vu', 'nam dinh vu', 'vip green', 'hict'] },
  { code: 'VNDAD', label: 'Đà Nẵng (Tiên Sa)', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['dad', 'da nang', 'danang', 'tien sa'] },
  { code: 'VNUIH', label: 'Quy Nhơn', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['quy nhon', 'quynhon', 'uih', 'binh dinh'] },
  { code: 'VNCLB', label: 'Cái Lân / Quảng Ninh', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['cai lan', 'quang ninh', 'ha long'] },
  { code: 'VNNSO', label: 'Nghi Sơn / Thanh Hóa', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['nghi son', 'thanh hoa'] },
  { code: 'VNCLO', label: 'Cửa Lò / Nghệ An', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['cua lo', 'nghe an', 'vinh'] },
  { code: 'VNVUT', label: 'Vũng Áng / Hà Tĩnh', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['vung ang', 'ha tinh'] },
  { code: 'VNCMY', label: 'Chân Mây / Huế', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['chan may', 'hue'] },
  { code: 'VNCLA', label: 'Chu Lai / Quảng Nam', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['chu lai', 'quang nam'] },
  { code: 'VNDQT', label: 'Dung Quất / Quảng Ngãi', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['dung quat', 'quang ngai'] },
  { code: 'VNCTO', label: 'Cần Thơ (Cái Cui)', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'SEA', aliases: ['can tho', 'cai cui', 'mekong'] },
  { code: 'VNHAN', label: 'Hà Nội (ICD Mỹ Đình / Nội Bài)', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'TRUCKING', aliases: ['han', 'ha noi', 'hanoi', 'noi bai', 'my dinh'] },
  { code: 'ICD-BD', label: 'ICD Sóng Thần / Bình Dương', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'TRUCKING', aliases: ['binh duong', 'song than', 'thuan an', 'di an', 'thu dau mot', 'vsip'] },
  { code: 'ICD-DN', label: 'ICD Đồng Nai / Amata / Long Bình', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'TRUCKING', aliases: ['dong nai', 'amata', 'bien hoa', 'long thanh', 'nhon trach', 'long binh'] },
  { code: 'ICD-LA', label: 'Long An (Đức Hòa / Bến Lức)', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'TRUCKING', aliases: ['long an', 'duc hoa', 'ben luc', 'can giuoc'] },
  { code: 'ICD-BN', label: 'Bắc Ninh (Yên Phong / Từ Sơn)', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'TRUCKING', aliases: ['bac ninh', 'yen phong', 'tu son', 'que vo'] },
  { code: 'ICD-BG', label: 'Bắc Giang (Quang Châu / Vân Trung)', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'TRUCKING', aliases: ['bac giang', 'quang chau', 'van trung'] },
  { code: 'ICD-HP', label: 'ICD Tân Cảng Hải Phòng', country: 'Vietnam', countryCode: 'VN', region: 'VIETNAM', type: 'TRUCKING', aliases: ['icd hai phong', 'tan cang hai phong'] },

  // Southeast Asia
  { code: 'SGSIN', label: 'Singapore', country: 'Singapore', countryCode: 'SG', region: 'SEA', type: 'SEA', aliases: ['singapore', 'sin', 'sg', 'psa', 'tuas'] },
  { code: 'MYPKG', label: 'Port Klang', country: 'Malaysia', countryCode: 'MY', region: 'SEA', type: 'SEA', aliases: ['port klang', 'klang', 'pkg', 'malaysia', 'northport', 'westports'] },
  { code: 'MYTPP', label: 'Tanjung Pelepas', country: 'Malaysia', countryCode: 'MY', region: 'SEA', type: 'SEA', aliases: ['tanjung pelepas', 'ptp', 'johor'] },
  { code: 'MYPEN', label: 'Penang', country: 'Malaysia', countryCode: 'MY', region: 'SEA', type: 'SEA', aliases: ['penang', 'pen', 'butterworth'] },
  { code: 'MYPGU', label: 'Pasir Gudang', country: 'Malaysia', countryCode: 'MY', region: 'SEA', type: 'SEA', aliases: ['pasir gudang', 'pgu'] },
  { code: 'MYBTU', label: 'Bintulu', country: 'Malaysia', countryCode: 'MY', region: 'SEA', type: 'SEA', aliases: ['bintulu', 'btu', 'sarawak'] },
  { code: 'MYBKI', label: 'Kota Kinabalu', country: 'Malaysia', countryCode: 'MY', region: 'SEA', type: 'SEA', aliases: ['kota kinabalu', 'sabah'] },
  { code: 'MYKCH', label: 'Kuching', country: 'Malaysia', countryCode: 'MY', region: 'SEA', type: 'SEA', aliases: ['kuching', 'kch'] },
  { code: 'THLCH', label: 'Laem Chabang', country: 'Thailand', countryCode: 'TH', region: 'SEA', type: 'SEA', aliases: ['laem chabang', 'lch', 'thailand'] },
  { code: 'THBKK', label: 'Bangkok (PAT / Klong Toey)', country: 'Thailand', countryCode: 'TH', region: 'SEA', type: 'SEA', aliases: ['bangkok', 'bkk', 'pat', 'klong toey'] },
  { code: 'THLKR', label: 'Lat Krabang ICD', country: 'Thailand', countryCode: 'TH', region: 'SEA', type: 'SEA', aliases: ['lat krabang', 'lkr'] },
  { code: 'THSGZ', label: 'Songkhla', country: 'Thailand', countryCode: 'TH', region: 'SEA', type: 'SEA', aliases: ['songkhla', 'sgz'] },
  { code: 'IDJKT', label: 'Jakarta (Tanjung Priok)', country: 'Indonesia', countryCode: 'ID', region: 'SEA', type: 'SEA', aliases: ['jakarta', 'tanjung priok', 'jkt', 'indonesia'] },
  { code: 'IDSUB', label: 'Surabaya (Tanjung Perak)', country: 'Indonesia', countryCode: 'ID', region: 'SEA', type: 'SEA', aliases: ['surabaya', 'sub', 'tanjung perak'] },
  { code: 'IDSRG', label: 'Semarang', country: 'Indonesia', countryCode: 'ID', region: 'SEA', type: 'SEA', aliases: ['semarang', 'srg'] },
  { code: 'IDBLW', label: 'Belawan (Medan)', country: 'Indonesia', countryCode: 'ID', region: 'SEA', type: 'SEA', aliases: ['belawan', 'medan', 'blw'] },
  { code: 'IDBTH', label: 'Batam', country: 'Indonesia', countryCode: 'ID', region: 'SEA', type: 'SEA', aliases: ['batam', 'bth'] },
  { code: 'PHMNL', label: 'Manila (North / South)', country: 'Philippines', countryCode: 'PH', region: 'SEA', type: 'SEA', aliases: ['manila', 'mnl', 'philippines', 'micp'] },
  { code: 'PHCEB', label: 'Cebu', country: 'Philippines', countryCode: 'PH', region: 'SEA', type: 'SEA', aliases: ['cebu', 'ceb'] },
  { code: 'PHDVO', label: 'Davao', country: 'Philippines', countryCode: 'PH', region: 'SEA', type: 'SEA', aliases: ['davao', 'dvo'] },
  { code: 'PHBTG', label: 'Batangas', country: 'Philippines', countryCode: 'PH', region: 'SEA', type: 'SEA', aliases: ['batangas', 'btg'] },
  { code: 'KHSIH', label: 'Sihanoukville', country: 'Cambodia', countryCode: 'KH', region: 'SEA', type: 'SEA', aliases: ['sihanoukville', 'sih', 'cambodia', 'kos'] },
  { code: 'KHPNH', label: 'Phnom Penh', country: 'Cambodia', countryCode: 'KH', region: 'SEA', type: 'SEA', aliases: ['phnom penh', 'pnh'] },
  { code: 'MMRGN', label: 'Yangon', country: 'Myanmar', countryCode: 'MM', region: 'SEA', type: 'SEA', aliases: ['yangon', 'rgn', 'myanmar'] },
  { code: 'BNMUA', label: 'Muara (Brunei)', country: 'Brunei', countryCode: 'BN', region: 'SEA', type: 'SEA', aliases: ['muara', 'brunei'] },

  // East Asia (China, Taiwan, Hong Kong, Japan, South Korea)
  { code: 'CNSHA', label: 'Shanghai (Thượng Hải)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['shanghai', 'thuong hai', 'sha', 'yangshan'] },
  { code: 'CNNGB', label: 'Ningbo (Ninh Ba)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['ningbo', 'ninh ba', 'ngb'] },
  { code: 'CNSZX', label: 'Shenzhen (Yantian / Shekou)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['shenzhen', 'yantian', 'shekou', 'chiwan', 'szx', 'tham quyen'] },
  { code: 'CNQIN', label: 'Qingdao (Thanh Đảo)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['qingdao', 'thanh dao', 'tao', 'qin'] },
  { code: 'CNTXG', label: 'Tianjin / Xingang (Thiên Tân)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['tianjin', 'xingang', 'thien tan', 'txg'] },
  { code: 'CNXMN', label: 'Xiamen (Hạ Môn)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['xiamen', 'ha mon', 'xmn'] },
  { code: 'CNGZG', label: 'Guangzhou / Nansha (Quảng Châu)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['guangzhou', 'nansha', 'huangpu', 'quang chau'] },
  { code: 'CNDLC', label: 'Dalian (Đại Liên)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['dalian', 'dai lien', 'dlc'] },
  { code: 'CNLYG', label: 'Lianyungang', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['lianyungang', 'lyg'] },
  { code: 'CNFOC', label: 'Fuzhou (Phúc Châu)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['fuzhou', 'phuc chau', 'foc'] },
  { code: 'CNZUH', label: 'Zhuhai / Zhongshan', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['zhuhai', 'zhongshan'] },
  { code: 'CNQZH', label: 'Qinzhou (Khâm Châu)', country: 'China', countryCode: 'CN', region: 'EAST_ASIA', type: 'SEA', aliases: ['qinzhou', 'kham chau'] },
  { code: 'HKHKG', label: 'Hong Kong', country: 'Hong Kong', countryCode: 'HK', region: 'EAST_ASIA', type: 'SEA', aliases: ['hong kong', 'hongkong', 'hkg'] },
  { code: 'TWKHH', label: 'Kaohsiung (Cao Hùng)', country: 'Taiwan', countryCode: 'TW', region: 'EAST_ASIA', type: 'SEA', aliases: ['kaohsiung', 'cao hung', 'khh', 'taiwan'] },
  { code: 'TWKEL', label: 'Keelung (Cơ Long)', country: 'Taiwan', countryCode: 'TW', region: 'EAST_ASIA', type: 'SEA', aliases: ['keelung', 'co long', 'kel'] },
  { code: 'TWTXG', label: 'Taichung (Đài Trung)', country: 'Taiwan', countryCode: 'TW', region: 'EAST_ASIA', type: 'SEA', aliases: ['taichung', 'dai trung', 'txg'] },
  { code: 'KRPUS', label: 'Busan', country: 'South Korea', countryCode: 'KR', region: 'EAST_ASIA', type: 'SEA', aliases: ['busan', 'pusan', 'pus', 'korea'] },
  { code: 'KRINC', label: 'Incheon', country: 'South Korea', countryCode: 'KR', region: 'EAST_ASIA', type: 'SEA', aliases: ['incheon', 'inc', 'icn'] },
  { code: 'KRKAN', label: 'Gwangyang', country: 'South Korea', countryCode: 'KR', region: 'EAST_ASIA', type: 'SEA', aliases: ['gwangyang', 'kwangyang', 'kan'] },
  { code: 'KRPTK', label: 'Pyeongtaek', country: 'South Korea', countryCode: 'KR', region: 'EAST_ASIA', type: 'SEA', aliases: ['pyeongtaek', 'ptk'] },
  { code: 'JPTYO', label: 'Tokyo', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['tokyo', 'tyo', 'japan'] },
  { code: 'JPYOK', label: 'Yokohama', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['yokohama', 'yok'] },
  { code: 'JPOSA', label: 'Osaka', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['osaka', 'osa'] },
  { code: 'JPKOB', label: 'Kobe', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['kobe', 'kob'] },
  { code: 'JPNGO', label: 'Nagoya', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['nagoya', 'ngo'] },
  { code: 'JPHKT', label: 'Hakata / Fukuoka', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['hakata', 'fukuoka', 'hkt'] },
  { code: 'JPMOJ', label: 'Moji', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['moji', 'kitakyushu'] },
  { code: 'JPONA', label: 'Onahama', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['onahama', 'fukushima'] },
  { code: 'JPSMZ', label: 'Shimizu', country: 'Japan', countryCode: 'JP', region: 'EAST_ASIA', type: 'SEA', aliases: ['shimizu', 'shizuoka'] },

  // South Asia
  { code: 'INNSA', label: 'Nhava Sheva (JNPT / Mumbai)', country: 'India', countryCode: 'IN', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['nhava sheva', 'jnpt', 'mumbai', 'india'] },
  { code: 'INMUN', label: 'Mundra', country: 'India', countryCode: 'IN', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['mundra', 'mun', 'gujarat'] },
  { code: 'INMAA', label: 'Chennai', country: 'India', countryCode: 'IN', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['chennai', 'madras', 'maa'] },
  { code: 'INCCU', label: 'Kolkata / Haldia', country: 'India', countryCode: 'IN', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['kolkata', 'calcutta', 'haldia', 'ccu'] },
  { code: 'INCOK', label: 'Cochin (Kochi)', country: 'India', countryCode: 'IN', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['cochin', 'kochi', 'cok'] },
  { code: 'INTUT', label: 'Tuticorin', country: 'India', countryCode: 'IN', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['tuticorin', 'tut'] },
  { code: 'INVTZ', label: 'Visakhapatnam', country: 'India', countryCode: 'IN', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['visakhapatnam', 'vizag', 'vtz'] },
  { code: 'INPIP', label: 'Pipavav', country: 'India', countryCode: 'IN', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['pipavav', 'pip'] },
  { code: 'BDCGP', label: 'Chittagong / Chattogram', country: 'Bangladesh', countryCode: 'BD', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['chittagong', 'chattogram', 'cgp', 'bangladesh'] },
  { code: 'BDMGL', label: 'Mongla', country: 'Bangladesh', countryCode: 'BD', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['mongla', 'mgl'] },
  { code: 'LKCMB', label: 'Colombo', country: 'Sri Lanka', countryCode: 'LK', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['colombo', 'cmb', 'sri lanka'] },
  { code: 'PKKHI', label: 'Karachi', country: 'Pakistan', countryCode: 'PK', region: 'SOUTH_ASIA', type: 'SEA', aliases: ['karachi', 'khi', 'pakistan', 'port qasim'] },

  // Middle East
  { code: 'AEJEA', label: 'Jebel Ali (Dubai)', country: 'UAE', countryCode: 'AE', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['jebel ali', 'dubai', 'jea', 'uae'] },
  { code: 'AEAUH', label: 'Abu Dhabi (Khalifa)', country: 'UAE', countryCode: 'AE', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['abu dhabi', 'khalifa', 'auh'] },
  { code: 'AESAJ', label: 'Sharjah (Khor Fakkan)', country: 'UAE', countryCode: 'AE', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['sharjah', 'khor fakkan'] },
  { code: 'SAJED', label: 'Jeddah', country: 'Saudi Arabia', countryCode: 'SA', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['jeddah', 'jed', 'saudi'] },
  { code: 'SADMM', label: 'Dammam', country: 'Saudi Arabia', countryCode: 'SA', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['dammam', 'dmm'] },
  { code: 'OMSOH', label: 'Sohar', country: 'Oman', countryCode: 'OM', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['sohar', 'oman'] },
  { code: 'OMSLL', label: 'Salalah', country: 'Oman', countryCode: 'OM', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['salalah', 'sll'] },
  { code: 'QAHMD', label: 'Hamad (Doha)', country: 'Qatar', countryCode: 'QA', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['hamad', 'doha', 'qatar'] },
  { code: 'KWSWK', label: 'Shuwaikh (Kuwait)', country: 'Kuwait', countryCode: 'KW', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['shuwaikh', 'kuwait'] },
  { code: 'JOAQJ', label: 'Aqaba', country: 'Jordan', countryCode: 'JO', region: 'MIDDLE_EAST', type: 'SEA', aliases: ['aqaba', 'jordan'] },

  // Europe
  { code: 'NLRTM', label: 'Rotterdam', country: 'Netherlands', countryCode: 'NL', region: 'EUROPE', type: 'SEA', aliases: ['rotterdam', 'rtm', 'netherlands'] },
  { code: 'BEANR', label: 'Antwerp-Bruges', country: 'Belgium', countryCode: 'BE', region: 'EUROPE', type: 'SEA', aliases: ['antwerp', 'anr', 'belgium', 'zeebrugge'] },
  { code: 'DEHAM', label: 'Hamburg', country: 'Germany', countryCode: 'DE', region: 'EUROPE', type: 'SEA', aliases: ['hamburg', 'ham', 'germany'] },
  { code: 'DEBRV', label: 'Bremerhaven', country: 'Germany', countryCode: 'DE', region: 'EUROPE', type: 'SEA', aliases: ['bremerhaven', 'brv'] },
  { code: 'GBFXT', label: 'Felixstowe', country: 'United Kingdom', countryCode: 'GB', region: 'EUROPE', type: 'SEA', aliases: ['felixstowe', 'fxt', 'uk'] },
  { code: 'GBSOU', label: 'Southampton', country: 'United Kingdom', countryCode: 'GB', region: 'EUROPE', type: 'SEA', aliases: ['southampton', 'sou'] },
  { code: 'GBLGP', label: 'London Gateway', country: 'United Kingdom', countryCode: 'GB', region: 'EUROPE', type: 'SEA', aliases: ['london gateway', 'london', 'lgp'] },
  { code: 'GBLIV', label: 'Liverpool', country: 'United Kingdom', countryCode: 'GB', region: 'EUROPE', type: 'SEA', aliases: ['liverpool', 'liv'] },
  { code: 'FRLEH', label: 'Le Havre', country: 'France', countryCode: 'FR', region: 'EUROPE', type: 'SEA', aliases: ['le havre', 'leh', 'france'] },
  { code: 'FRFOS', label: 'Marseille / Fos-sur-Mer', country: 'France', countryCode: 'FR', region: 'EUROPE', type: 'SEA', aliases: ['marseille', 'fos'] },
  { code: 'ESALG', label: 'Algeciras', country: 'Spain', countryCode: 'ES', region: 'EUROPE', type: 'SEA', aliases: ['algeciras', 'alg', 'spain'] },
  { code: 'ESVLC', label: 'Valencia', country: 'Spain', countryCode: 'ES', region: 'EUROPE', type: 'SEA', aliases: ['valencia', 'vlc'] },
  { code: 'ESBCN', label: 'Barcelona', country: 'Spain', countryCode: 'ES', region: 'EUROPE', type: 'SEA', aliases: ['barcelona', 'bcn'] },
  { code: 'ITGOA', label: 'Genoa', country: 'Italy', countryCode: 'IT', region: 'EUROPE', type: 'SEA', aliases: ['genoa', 'goa', 'italy'] },
  { code: 'ITSPE', label: 'La Spezia', country: 'Italy', countryCode: 'IT', region: 'EUROPE', type: 'SEA', aliases: ['la spezia', 'spezia'] },
  { code: 'ITVCE', label: 'Venice / Trieste', country: 'Italy', countryCode: 'IT', region: 'EUROPE', type: 'SEA', aliases: ['venice', 'trieste'] },
  { code: 'GRPIR', label: 'Piraeus (Athens)', country: 'Greece', countryCode: 'GR', region: 'EUROPE', type: 'SEA', aliases: ['piraeus', 'athens', 'greece'] },
  { code: 'PTLEI', label: 'Leixões / Lisbon', country: 'Portugal', countryCode: 'PT', region: 'EUROPE', type: 'SEA', aliases: ['lisbon', 'leixoes', 'portugal'] },
  { code: 'TRIST', label: 'Istanbul (Ambarli)', country: 'Turkey', countryCode: 'TR', region: 'EUROPE', type: 'SEA', aliases: ['istanbul', 'ambarli', 'turkey'] },
  { code: 'TRMER', label: 'Mersin', country: 'Turkey', countryCode: 'TR', region: 'EUROPE', type: 'SEA', aliases: ['mersin', 'mer'] },
  { code: 'PLGDN', label: 'Gdansk', country: 'Poland', countryCode: 'PL', region: 'EUROPE', type: 'SEA', aliases: ['gdansk', 'gdynia', 'poland'] },
  { code: 'SEGOT', label: 'Gothenburg', country: 'Sweden', countryCode: 'SE', region: 'EUROPE', type: 'SEA', aliases: ['gothenburg', 'sweden'] },
  { code: 'DKAAR', label: 'Aarhus / Copenhagen', country: 'Denmark', countryCode: 'DK', region: 'EUROPE', type: 'SEA', aliases: ['aarhus', 'copenhagen', 'denmark'] },
  { code: 'SIKOP', label: 'Koper', country: 'Slovenia', countryCode: 'SI', region: 'EUROPE', type: 'SEA', aliases: ['koper', 'slovenia'] },
  { code: 'ROCND', label: 'Constanta', country: 'Romania', countryCode: 'RO', region: 'EUROPE', type: 'SEA', aliases: ['constanta', 'romania'] },
  { code: 'IEDUB', label: 'Dublin', country: 'Ireland', countryCode: 'IE', region: 'EUROPE', type: 'SEA', aliases: ['dublin', 'ireland'] },

  // Americas (USA, Canada, Latin America)
  { code: 'USLAX', label: 'Los Angeles, CA', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['los angeles', 'la', 'lax', 'usa'] },
  { code: 'USLGB', label: 'Long Beach, CA', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['long beach', 'lgb'] },
  { code: 'USOAK', label: 'Oakland, CA', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['oakland', 'oak', 'san francisco'] },
  { code: 'USSEA', label: 'Seattle / Tacoma, WA', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['seattle', 'tacoma', 'sea'] },
  { code: 'USNYC', label: 'New York / New Jersey', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['new york', 'new jersey', 'nyc', 'ny'] },
  { code: 'USSAV', label: 'Savannah, GA', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['savannah', 'sav'] },
  { code: 'USCHS', label: 'Charleston, SC', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['charleston', 'chs'] },
  { code: 'USORF', label: 'Norfolk, VA', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['norfolk', 'orf'] },
  { code: 'USHOU', label: 'Houston, TX', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['houston', 'hou', 'texas'] },
  { code: 'USMIA', label: 'Miami, FL', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['miami', 'mia', 'florida'] },
  { code: 'USBAL', label: 'Baltimore, MD', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['baltimore', 'bal'] },
  { code: 'USCHI', label: 'Chicago (IPI Ramp)', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['chicago', 'chi', 'ipi'] },
  { code: 'USDAL', label: 'Dallas (IPI Ramp)', country: 'USA', countryCode: 'US', region: 'AMERICAS', type: 'SEA', aliases: ['dallas', 'dal'] },
  { code: 'CAVAN', label: 'Vancouver, BC', country: 'Canada', countryCode: 'CA', region: 'AMERICAS', type: 'SEA', aliases: ['vancouver', 'van', 'canada'] },
  { code: 'CAPRR', label: 'Prince Rupert, BC', country: 'Canada', countryCode: 'CA', region: 'AMERICAS', type: 'SEA', aliases: ['prince rupert', 'prr'] },
  { code: 'CAMTR', label: 'Montreal, QC', country: 'Canada', countryCode: 'CA', region: 'AMERICAS', type: 'SEA', aliases: ['montreal', 'mtr'] },
  { code: 'CATOR', label: 'Toronto (IPI)', country: 'Canada', countryCode: 'CA', region: 'AMERICAS', type: 'SEA', aliases: ['toronto', 'tor'] },
  { code: 'MXZLO', label: 'Manzanillo', country: 'Mexico', countryCode: 'MX', region: 'AMERICAS', type: 'SEA', aliases: ['manzanillo', 'zlo', 'mexico'] },
  { code: 'MXLZC', label: 'Lazaro Cardenas', country: 'Mexico', countryCode: 'MX', region: 'AMERICAS', type: 'SEA', aliases: ['lazaro cardenas', 'lzc'] },
  { code: 'BRSSZ', label: 'Santos', country: 'Brazil', countryCode: 'BR', region: 'AMERICAS', type: 'SEA', aliases: ['santos', 'ssz', 'brazil'] },
  { code: 'BRPNG', label: 'Paranaguá', country: 'Brazil', countryCode: 'BR', region: 'AMERICAS', type: 'SEA', aliases: ['paranagua', 'png'] },
  { code: 'ARBUE', label: 'Buenos Aires', country: 'Argentina', countryCode: 'AR', region: 'AMERICAS', type: 'SEA', aliases: ['buenos aires', 'bue', 'argentina'] },
  { code: 'CLVAP', label: 'Valparaíso / San Antonio', country: 'Chile', countryCode: 'CL', region: 'AMERICAS', type: 'SEA', aliases: ['valparaiso', 'san antonio', 'chile'] },
  { code: 'PECLL', label: 'Callao (Lima)', country: 'Peru', countryCode: 'PE', region: 'AMERICAS', type: 'SEA', aliases: ['callao', 'lima', 'peru'] },
  { code: 'COCTG', label: 'Cartagena / Buenaventura', country: 'Colombia', countryCode: 'CO', region: 'AMERICAS', type: 'SEA', aliases: ['cartagena', 'buenaventura', 'colombia'] },
  { code: 'PABLB', label: 'Balboa / Colón (Panama)', country: 'Panama', countryCode: 'PA', region: 'AMERICAS', type: 'SEA', aliases: ['panama', 'balboa', 'colon', 'manzanillo pa'] },

  // Africa
  { code: 'EGPSD', label: 'Port Said / Alexandria', country: 'Egypt', countryCode: 'EG', region: 'AFRICA', type: 'SEA', aliases: ['port said', 'alexandria', 'damietta', 'egypt'] },
  { code: 'MAPTM', label: 'Tanger Med / Casablanca', country: 'Morocco', countryCode: 'MA', region: 'AFRICA', type: 'SEA', aliases: ['tanger med', 'casablanca', 'morocco'] },
  { code: 'ZADUR', label: 'Durban', country: 'South Africa', countryCode: 'ZA', region: 'AFRICA', type: 'SEA', aliases: ['durban', 'south africa', 'dur'] },
  { code: 'ZACPT', label: 'Cape Town', country: 'South Africa', countryCode: 'ZA', region: 'AFRICA', type: 'SEA', aliases: ['cape town', 'cpt'] },
  { code: 'KEMBA', label: 'Mombasa', country: 'Kenya', countryCode: 'KE', region: 'AFRICA', type: 'SEA', aliases: ['mombasa', 'kenya', 'mba'] },
  { code: 'TZDAR', label: 'Dar es Salaam', country: 'Tanzania', countryCode: 'TZ', region: 'AFRICA', type: 'SEA', aliases: ['dar es salaam', 'tanzania'] },
  { code: 'NGLOS', label: 'Lagos (Apapa / Tin Can)', country: 'Nigeria', countryCode: 'NG', region: 'AFRICA', type: 'SEA', aliases: ['lagos', 'apapa', 'nigeria'] },
  { code: 'GHTEM', label: 'Tema (Accra)', country: 'Ghana', countryCode: 'GH', region: 'AFRICA', type: 'SEA', aliases: ['tema', 'accra', 'ghana'] },
  { code: 'CIABJ', label: 'Abidjan', country: 'Côte d’Ivoire', countryCode: 'CI', region: 'AFRICA', type: 'SEA', aliases: ['abidjan', 'ivory coast'] },

  // Oceania
  { code: 'AUSYD', label: 'Sydney (Port Botany)', country: 'Australia', countryCode: 'AU', region: 'OCEANIA', type: 'SEA', aliases: ['sydney', 'syd', 'botany', 'australia'] },
  { code: 'AUMEL', label: 'Melbourne', country: 'Australia', countryCode: 'AU', region: 'OCEANIA', type: 'SEA', aliases: ['melbourne', 'mel'] },
  { code: 'AUBNE', label: 'Brisbane', country: 'Australia', countryCode: 'AU', region: 'OCEANIA', type: 'SEA', aliases: ['brisbane', 'bne'] },
  { code: 'AUFRE', label: 'Fremantle (Perth)', country: 'Australia', countryCode: 'AU', region: 'OCEANIA', type: 'SEA', aliases: ['fremantle', 'perth', 'fre'] },
  { code: 'AUADL', label: 'Adelaide', country: 'Australia', countryCode: 'AU', region: 'OCEANIA', type: 'SEA', aliases: ['adelaide', 'adl'] },
  { code: 'NZAKL', label: 'Auckland', country: 'New Zealand', countryCode: 'NZ', region: 'OCEANIA', type: 'SEA', aliases: ['auckland', 'akl', 'new zealand'] },
  { code: 'NZTRG', label: 'Tauranga', country: 'New Zealand', countryCode: 'NZ', region: 'OCEANIA', type: 'SEA', aliases: ['tauranga', 'trg'] },
  { code: 'NZLYT', label: 'Lyttelton', country: 'New Zealand', countryCode: 'NZ', region: 'OCEANIA', type: 'SEA', aliases: ['lyttelton', 'christchurch'] },
];

export const GLOBAL_PORTS_AS_CATALOG: PortMaster[] = GLOBAL_SEAPORTS.map((p) => ({
  code: p.code,
  name: p.label,
  country: p.country,
  type: p.type,
}));

export const GLOBAL_CARRIERS: Carrier[] = [
  // Top Global Ocean Carriers (by global TEU capacity + Intra-Asia leaders serving Vietnam)
  { id: 'car-msc', code: 'MSC', name: 'MSC (Mediterranean Shipping Co.)', type: 'OCEAN', scac: 'MSCU', onTimeRate: 88.4, rating: 4.6, contactEmail: 'vn.pricing@msc.com' },
  { id: 'car-msk', code: 'MAERSK', name: 'Maersk Line', type: 'OCEAN', scac: 'MAEU', onTimeRate: 92.1, rating: 4.8, contactEmail: 'vn.quotes@maersk.com' },
  { id: 'car-cma', code: 'CMA', name: 'CMA CGM', type: 'OCEAN', scac: 'CMDU', onTimeRate: 86.7, rating: 4.5, contactEmail: 'sgn.sales@cma-cgm.com' },
  { id: 'car-cos', code: 'COSCO', name: 'COSCO Shipping Lines', type: 'OCEAN', scac: 'COSU', onTimeRate: 87.9, rating: 4.5, contactEmail: 'vn.sales@coscoshipping.com' },
  { id: 'car-hpl', code: 'HPL', name: 'Hapag-Lloyd', type: 'OCEAN', scac: 'HLCU', onTimeRate: 90.8, rating: 4.7, contactEmail: 'vietnam@hlag.com' },
  { id: 'car-one', code: 'ONE', name: 'ONE (Ocean Network Express)', type: 'OCEAN', scac: 'ONEY', onTimeRate: 90.2, rating: 4.7, contactEmail: 'vn.desk@one-line.com' },
  { id: 'car-emc', code: 'EMC', name: 'Evergreen Line', type: 'OCEAN', scac: 'EGLV', onTimeRate: 88.9, rating: 4.6, contactEmail: 'pricing@evergreen-shipping.vn' },
  { id: 'car-hmm', code: 'HMM', name: 'HMM (Hyundai Merchant Marine)', type: 'OCEAN', scac: 'HDMU', onTimeRate: 89.1, rating: 4.5, contactEmail: 'sgn.exp@hmm21.com' },
  { id: 'car-yml', code: 'YML', name: 'Yang Ming Marine Transport', type: 'OCEAN', scac: 'YMLU', onTimeRate: 87.5, rating: 4.5, contactEmail: 'sales@yangming.vn' },
  { id: 'car-zim', code: 'ZIM', name: 'ZIM Integrated Shipping', type: 'OCEAN', scac: 'ZIMU', onTimeRate: 86.2, rating: 4.4, contactEmail: 'vn.cs@zim.com' },
  { id: 'car-whl', code: 'WHL', name: 'Wan Hai Lines', type: 'OCEAN', scac: 'WHLC', onTimeRate: 88.3, rating: 4.5, contactEmail: 'hcm.sales@wanhai.com' },
  { id: 'car-pil', code: 'PIL', name: 'PIL (Pacific International Lines)', type: 'OCEAN', scac: 'PCIU', onTimeRate: 85.4, rating: 4.3, contactEmail: 'sales@sgn.pilship.com' },
  { id: 'car-oocl', code: 'OOCL', name: 'OOCL (Orient Overseas Container Line)', type: 'OCEAN', scac: 'OOLU', onTimeRate: 91.0, rating: 4.7, contactEmail: 'sgn.sales@oocl.com' },
  { id: 'car-sitc', code: 'SITC', name: 'SITC Container Lines', type: 'OCEAN', scac: 'SITC', onTimeRate: 89.5, rating: 4.6, contactEmail: 'sales@sitc.com.vn' },
  { id: 'car-kmtc', code: 'KMTC', name: 'KMTC Line', type: 'OCEAN', scac: 'KMTC', onTimeRate: 89.0, rating: 4.5, contactEmail: 'sgn.sales@kmtc.vn' },
  { id: 'car-snk', code: 'SINOKOR', name: 'Sinokor Merchant Marine', type: 'OCEAN', scac: 'SNKO', onTimeRate: 86.9, rating: 4.4, contactEmail: 'vn.sales@sinokor.co.kr' },
  { id: 'car-hal', code: 'HEUNG-A', name: 'Heung-A Line', type: 'OCEAN', scac: 'HALU', onTimeRate: 86.4, rating: 4.3, contactEmail: 'pricing@heung-a.vn' },
  { id: 'car-tsl', code: 'TSL', name: 'T.S. Lines', type: 'OCEAN', scac: 'TSLU', onTimeRate: 85.8, rating: 4.3, contactEmail: 'sales@tslines.vn' },
  { id: 'car-rcl', code: 'RCL', name: 'Regional Container Lines (RCL)', type: 'OCEAN', scac: 'REGU', onTimeRate: 85.2, rating: 4.3, contactEmail: 'vn.sales@rclgroup.com' },
  { id: 'car-sml', code: 'SM LINE', name: 'SM Line Corporation', type: 'OCEAN', scac: 'SMLM', onTimeRate: 84.9, rating: 4.2, contactEmail: 'sales@smline.com' },
  { id: 'car-nml', code: 'NAMSUNG', name: 'Namsung Shipping', type: 'OCEAN', scac: 'NSRU', onTimeRate: 86.1, rating: 4.3, contactEmail: 'sales@namsung.vn' },
  { id: 'car-ckl', code: 'CKLINE', name: 'CK Line', type: 'OCEAN', scac: 'CKLU', onTimeRate: 85.7, rating: 4.2, contactEmail: 'vn@ckline.co.kr' },
  { id: 'car-ial', code: 'IAL', name: 'Interasia Lines', type: 'OCEAN', scac: 'IALU', onTimeRate: 86.5, rating: 4.4, contactEmail: 'vn.sales@interasia.cc' },
  { id: 'car-smu', code: 'SAMUDERA', name: 'Samudera Shipping Line', type: 'OCEAN', scac: 'SIKU', onTimeRate: 84.6, rating: 4.2, contactEmail: 'sales@samudera.vn' },
  { id: 'car-cnc', code: 'CNC', name: 'CNC Line (CMA CGM Group)', type: 'OCEAN', scac: 'CMDU', onTimeRate: 87.2, rating: 4.4, contactEmail: 'vn.cnc@cma-cgm.com' },
  { id: 'car-mcc', code: 'MCC', name: 'Sealand / MCC Transport (Maersk)', type: 'OCEAN', scac: 'MAEU', onTimeRate: 90.4, rating: 4.6, contactEmail: 'vn.mcc@maersk.com' },
  { id: 'car-gsl', code: 'GSL', name: 'Gold Star Line', type: 'OCEAN', scac: 'GSLU', onTimeRate: 85.5, rating: 4.3, contactEmail: 'vn.sales@gslltd.com' },
  { id: 'car-esl', code: 'ESL', name: 'Emirates Shipping Line', type: 'OCEAN', scac: 'ESPU', onTimeRate: 84.8, rating: 4.2, contactEmail: 'sgn@emiratesline.com' },
  { id: 'car-ark', code: 'ARKAS', name: 'Arkas Line', type: 'OCEAN', scac: 'ARKU', onTimeRate: 85.0, rating: 4.3, contactEmail: 'info@arkasline.com' },
  { id: 'car-trk', code: 'TURKON', name: 'Turkon Line', type: 'OCEAN', scac: 'TRKU', onTimeRate: 84.5, rating: 4.2, contactEmail: 'info@turkon.com' },
  { id: 'car-swr', code: 'SWIRE', name: 'Swire Shipping', type: 'OCEAN', scac: 'CHVW', onTimeRate: 86.0, rating: 4.4, contactEmail: 'sales@swireshipping.com' },
  { id: 'car-mts', code: 'MATSON', name: 'Matson Navigation', type: 'OCEAN', scac: 'MATS', onTimeRate: 93.4, rating: 4.8, contactEmail: 'sales@matson.com' },
  { id: 'car-grm', code: 'GRIMALDI', name: 'Grimaldi Lines (Ro-Ro / Container)', type: 'OCEAN', scac: 'GRIU', onTimeRate: 83.9, rating: 4.1, contactEmail: 'sales@grimaldi.napoli.it' },
  { id: 'car-kln', code: 'PANOCEAN', name: 'Pan Ocean Container', type: 'OCEAN', scac: 'POBU', onTimeRate: 85.1, rating: 4.2, contactEmail: 'sales@panocean.com' },
  { id: 'car-asl', code: 'ASL', name: 'Asean Seas Line (ASL)', type: 'OCEAN', scac: 'ASLU', onTimeRate: 84.4, rating: 4.1, contactEmail: 'vn.sales@aseanseas.com' },
  { id: 'car-dj', code: 'DONGJIN', name: 'Dongjin Shipping', type: 'OCEAN', scac: 'DJSC', onTimeRate: 85.3, rating: 4.2, contactEmail: 'sales@djshipping.co.kr' },
  { id: 'car-cul', code: 'CULINES', name: 'CU Lines (China United Lines)', type: 'OCEAN', scac: 'CULU', onTimeRate: 84.0, rating: 4.1, contactEmail: 'vn.sales@culines.com' },
  { id: 'car-ant', code: 'ANTONG', name: 'Antong / QASC Holdings', type: 'OCEAN', scac: 'ANTG', onTimeRate: 83.5, rating: 4.0, contactEmail: 'sales@antong.cn' },
  // Vietnam Domestic Sea
  { id: 'car-hai', code: 'HAIAN', name: 'Hải An Container Lines (Domestic)', type: 'OCEAN', scac: 'HATS', onTimeRate: 91.2, rating: 4.6, contactEmail: 'booking@haianlines.vn' },
  { id: 'car-gls', code: 'GLS', name: 'GLS Shipping (Nội địa VN)', type: 'OCEAN', scac: 'GLSV', onTimeRate: 89.4, rating: 4.4, contactEmail: 'sales@gls.vn' },
];

// Vietnam Provincial Container Trucking Reference Rates (by Port Hub)
export interface ProvinceTruckingRate {
  province: string;
  region: 'SOUTH' | 'NORTH' | 'CENTRAL';
  hub: 'Cát Lái' | 'Cái Mép' | 'Hải Phòng' | 'Đà Nẵng';
  distanceKm: number;
  rate20dcKvnd: number; // nghìn VNĐ / chuyến (khứ hồi)
  rate40hcKvnd: number; // nghìn VNĐ / chuyến (khứ hồi)
  loloAvgKvnd: number;
  tollAvgKvnd: number;
  infraAvgKvnd: number;
}

export const VIETNAM_PROVINCE_TRUCKING_RATES: ProvinceTruckingRate[] = [
  // Miền Nam — Cát Lái & Cái Mép
  { province: 'TP.HCM (Thủ Đức / Q.7 / Củ Chi)', region: 'SOUTH', hub: 'Cát Lái', distanceKm: 28, rate20dcKvnd: 2850, rate40hcKvnd: 3350, loloAvgKvnd: 1650, tollAvgKvnd: 180, infraAvgKvnd: 500 },
  { province: 'Bình Dương', region: 'SOUTH', hub: 'Cát Lái', distanceKm: 42, rate20dcKvnd: 4150, rate40hcKvnd: 4740, loloAvgKvnd: 1650, tollAvgKvnd: 320, infraAvgKvnd: 500 },
  { province: 'Đồng Nai', region: 'SOUTH', hub: 'Cát Lái', distanceKm: 48, rate20dcKvnd: 4350, rate40hcKvnd: 4980, loloAvgKvnd: 1650, tollAvgKvnd: 360, infraAvgKvnd: 500 },
  { province: 'Long An', region: 'SOUTH', hub: 'Cát Lái', distanceKm: 55, rate20dcKvnd: 4850, rate40hcKvnd: 5550, loloAvgKvnd: 1650, tollAvgKvnd: 420, infraAvgKvnd: 500 },
  { province: 'Tây Ninh', region: 'SOUTH', hub: 'Cát Lái', distanceKm: 88, rate20dcKvnd: 6450, rate40hcKvnd: 7280, loloAvgKvnd: 1650, tollAvgKvnd: 560, infraAvgKvnd: 500 },
  { province: 'Tiền Giang / Mỹ Tho', region: 'SOUTH', hub: 'Cát Lái', distanceKm: 82, rate20dcKvnd: 6150, rate40hcKvnd: 6950, loloAvgKvnd: 1650, tollAvgKvnd: 540, infraAvgKvnd: 500 },
  { province: 'Bình Phước', region: 'SOUTH', hub: 'Cát Lái', distanceKm: 112, rate20dcKvnd: 7600, rate40hcKvnd: 8550, loloAvgKvnd: 1650, tollAvgKvnd: 680, infraAvgKvnd: 500 },
  { province: 'Cần Thơ / Đồng Tháp', region: 'SOUTH', hub: 'Cát Lái', distanceKm: 175, rate20dcKvnd: 10800, rate40hcKvnd: 12100, loloAvgKvnd: 1650, tollAvgKvnd: 920, infraAvgKvnd: 500 },
  { province: 'Bà Rịa - Vũng Tàu', region: 'SOUTH', hub: 'Cái Mép', distanceKm: 22, rate20dcKvnd: 2700, rate40hcKvnd: 3150, loloAvgKvnd: 1750, tollAvgKvnd: 160, infraAvgKvnd: 250 },
  { province: 'Đồng Nai (Nhơn Trạch / Long Thành)', region: 'SOUTH', hub: 'Cái Mép', distanceKm: 52, rate20dcKvnd: 4650, rate40hcKvnd: 5280, loloAvgKvnd: 1750, tollAvgKvnd: 340, infraAvgKvnd: 250 },
  { province: 'Bình Dương (kéo Cái Mép)', region: 'SOUTH', hub: 'Cái Mép', distanceKm: 96, rate20dcKvnd: 6750, rate40hcKvnd: 7620, loloAvgKvnd: 1750, tollAvgKvnd: 580, infraAvgKvnd: 250 },

  // Miền Bắc — Hải Phòng
  { province: 'Hải Phòng (nội tỉnh)', region: 'NORTH', hub: 'Hải Phòng', distanceKm: 24, rate20dcKvnd: 2600, rate40hcKvnd: 3050, loloAvgKvnd: 1550, tollAvgKvnd: 150, infraAvgKvnd: 500 },
  { province: 'Hải Dương', region: 'NORTH', hub: 'Hải Phòng', distanceKm: 62, rate20dcKvnd: 4250, rate40hcKvnd: 4850, loloAvgKvnd: 1550, tollAvgKvnd: 380, infraAvgKvnd: 500 },
  { province: 'Hưng Yên', region: 'NORTH', hub: 'Hải Phòng', distanceKm: 88, rate20dcKvnd: 5250, rate40hcKvnd: 5980, loloAvgKvnd: 1550, tollAvgKvnd: 490, infraAvgKvnd: 500 },
  { province: 'Bắc Ninh', region: 'NORTH', hub: 'Hải Phòng', distanceKm: 118, rate20dcKvnd: 6400, rate40hcKvnd: 7250, loloAvgKvnd: 1550, tollAvgKvnd: 610, infraAvgKvnd: 500 },
  { province: 'Hà Nội', region: 'NORTH', hub: 'Hải Phòng', distanceKm: 124, rate20dcKvnd: 6650, rate40hcKvnd: 7550, loloAvgKvnd: 1550, tollAvgKvnd: 640, infraAvgKvnd: 500 },
  { province: 'Bắc Giang', region: 'NORTH', hub: 'Hải Phòng', distanceKm: 142, rate20dcKvnd: 7450, rate40hcKvnd: 8420, loloAvgKvnd: 1550, tollAvgKvnd: 720, infraAvgKvnd: 500 },
  { province: 'Vĩnh Phúc', region: 'NORTH', hub: 'Hải Phòng', distanceKm: 158, rate20dcKvnd: 8100, rate40hcKvnd: 9150, loloAvgKvnd: 1550, tollAvgKvnd: 790, infraAvgKvnd: 500 },
  { province: 'Thái Nguyên', region: 'NORTH', hub: 'Hải Phòng', distanceKm: 176, rate20dcKvnd: 8900, rate40hcKvnd: 10050, loloAvgKvnd: 1550, tollAvgKvnd: 860, infraAvgKvnd: 500 },

  // Miền Trung — Đà Nẵng
  { province: 'Đà Nẵng (nội tỉnh)', region: 'CENTRAL', hub: 'Đà Nẵng', distanceKm: 20, rate20dcKvnd: 2450, rate40hcKvnd: 2900, loloAvgKvnd: 1450, tollAvgKvnd: 120, infraAvgKvnd: 300 },
  { province: 'Quảng Nam', region: 'CENTRAL', hub: 'Đà Nẵng', distanceKm: 56, rate20dcKvnd: 4150, rate40hcKvnd: 4750, loloAvgKvnd: 1450, tollAvgKvnd: 280, infraAvgKvnd: 300 },
  { province: 'Thừa Thiên Huế', region: 'CENTRAL', hub: 'Đà Nẵng', distanceKm: 92, rate20dcKvnd: 5650, rate40hcKvnd: 6420, loloAvgKvnd: 1450, tollAvgKvnd: 410, infraAvgKvnd: 300 },
  { province: 'Quảng Ngãi', region: 'CENTRAL', hub: 'Đà Nẵng', distanceKm: 128, rate20dcKvnd: 7150, rate40hcKvnd: 8100, loloAvgKvnd: 1450, tollAvgKvnd: 520, infraAvgKvnd: 300 },
];

// Carrier Local Charge Benchmark Matrix (Vietnam Export FCL 40HC reference, VND & USD)
export interface CarrierLocalChargeProfile {
  carrierCode: string;
  carrierName: string;
  alliance: string;
  thc20Usd: number;
  thc40Usd: number;
  docBlUsd: number;
  sealUsd: number;
  telexUsd: number;
  lssUsd: number;
  cicUsd: number;
  freeDemDetDays: number;
  noteVi: string;
}

export const CARRIER_LOCAL_CHARGE_MATRIX: CarrierLocalChargeProfile[] = [
  { carrierCode: 'MAERSK', carrierName: 'Maersk Line', alliance: 'Gemini', thc20Usd: 135, thc40Usd: 215, docBlUsd: 45, sealUsd: 11, telexUsd: 35, lssUsd: 45, cicUsd: 0, freeDemDetDays: 14, noteVi: 'Đặt booking online nhanh, phụ phí ổn định' },
  { carrierCode: 'MSC', carrierName: 'MSC', alliance: 'Independent', thc20Usd: 132, thc40Usd: 210, docBlUsd: 42, sealUsd: 10, telexUsd: 30, lssUsd: 40, cicUsd: 0, freeDemDetDays: 14, noteVi: 'Nhiều chuyến thẳng Cái Mép → Mỹ/EU' },
  { carrierCode: 'CMA', carrierName: 'CMA CGM', alliance: 'Ocean Alliance', thc20Usd: 138, thc40Usd: 222, docBlUsd: 48, sealUsd: 12, telexUsd: 35, lssUsd: 50, cicUsd: 0, freeDemDetDays: 10, noteVi: 'Mạng lưới phủ mạnh EU & Trung Đông' },
  { carrierCode: 'COSCO', carrierName: 'COSCO Shipping', alliance: 'Ocean Alliance', thc20Usd: 128, thc40Usd: 205, docBlUsd: 40, sealUsd: 10, telexUsd: 30, lssUsd: 35, cicUsd: 0, freeDemDetDays: 14, noteVi: 'Lợi thế giá tốt tuyến Trung Quốc, Nội Á & Mỹ' },
  { carrierCode: 'ONE', carrierName: 'ONE', alliance: 'Premier Alliance', thc20Usd: 135, thc40Usd: 218, docBlUsd: 45, sealUsd: 11, telexUsd: 32, lssUsd: 42, cicUsd: 0, freeDemDetDays: 14, noteVi: 'Đúng lịch tàu cao tuyến Nhật/Mỹ/EU' },
  { carrierCode: 'HPL', carrierName: 'Hapag-Lloyd', alliance: 'Gemini', thc20Usd: 140, thc40Usd: 225, docBlUsd: 50, sealUsd: 12, telexUsd: 35, lssUsd: 48, cicUsd: 0, freeDemDetDays: 12, noteVi: 'Dịch vụ chứng từ & container lạnh tốt' },
  { carrierCode: 'EMC', carrierName: 'Evergreen Line', alliance: 'Ocean Alliance', thc20Usd: 130, thc40Usd: 208, docBlUsd: 40, sealUsd: 10, telexUsd: 30, lssUsd: 38, cicUsd: 0, freeDemDetDays: 14, noteVi: 'Thế mạnh tuyến Mỹ, Đài Loan & Ấn Độ' },
  { carrierCode: 'HMM', carrierName: 'HMM', alliance: 'Premier Alliance', thc20Usd: 130, thc40Usd: 206, docBlUsd: 42, sealUsd: 10, telexUsd: 30, lssUsd: 40, cicUsd: 0, freeDemDetDays: 14, noteVi: 'Cước tốt đi Mỹ/Hàn Quốc, slot rộng' },
  { carrierCode: 'YML', carrierName: 'Yang Ming', alliance: 'Premier Alliance', thc20Usd: 131, thc40Usd: 210, docBlUsd: 40, sealUsd: 10, telexUsd: 32, lssUsd: 42, cicUsd: 0, freeDemDetDays: 14, noteVi: 'Lịch tàu đều đặn tuyến Bờ Đông/Tây Mỹ' },
  { carrierCode: 'ZIM', carrierName: 'ZIM', alliance: 'Independent', thc20Usd: 142, thc40Usd: 230, docBlUsd: 48, sealUsd: 12, telexUsd: 35, lssUsd: 55, cicUsd: 0, freeDemDetDays: 12, noteVi: 'Tuyến tốc hành đi US East Coast & Israel' },
  { carrierCode: 'WHL', carrierName: 'Wan Hai Lines', alliance: 'Intra-Asia', thc20Usd: 125, thc40Usd: 198, docBlUsd: 38, sealUsd: 9, telexUsd: 25, lssUsd: 30, cicUsd: 35, freeDemDetDays: 10, noteVi: 'Mạnh tuyến Nội Á, Ấn Độ, có thể thu CIC mùa cao điểm' },
  { carrierCode: 'SITC', carrierName: 'SITC Lines', alliance: 'Intra-Asia', thc20Usd: 122, thc40Usd: 192, docBlUsd: 35, sealUsd: 8, telexUsd: 25, lssUsd: 28, cicUsd: 30, freeDemDetDays: 10, noteVi: 'Tần suất cao Việt Nam – Trung Quốc/Nhật/Hàn' },
  { carrierCode: 'KMTC', carrierName: 'KMTC Line', alliance: 'Intra-Asia', thc20Usd: 124, thc40Usd: 196, docBlUsd: 38, sealUsd: 9, telexUsd: 28, lssUsd: 32, cicUsd: 25, freeDemDetDays: 10, noteVi: 'Chuyên tuyến Hàn Quốc, Thái Lan, Malaysia' },
];

export function computeCarrierLocalTotal(profile: CarrierLocalChargeProfile, size: '20DC' | '40HC' = '40HC'): number {
  const thc = size === '20DC' ? profile.thc20Usd : profile.thc40Usd;
  return thc + profile.docBlUsd + profile.sealUsd + profile.telexUsd + profile.lssUsd + profile.cicUsd;
}

export function buildCarrierLocalChargeLines(
  carrierName: string,
  containerType: '20DC' | '40HC' = '40HC'
): Array<{
  code: string;
  description: string;
  basis: 'PER_CONTAINER' | 'PER_BL';
  currency: CurrencyCode;
  unitBuy: number;
  unitSell: number;
}> {
  const norm = carrierName.toLowerCase();
  const profile =
    CARRIER_LOCAL_CHARGE_MATRIX.find(
      (p) => norm.includes(p.carrierCode.toLowerCase()) || norm.includes(p.carrierName.toLowerCase())
    ) || CARRIER_LOCAL_CHARGE_MATRIX[0];

  const thc = containerType === '20DC' ? profile.thc20Usd : profile.thc40Usd;
  const lines: Array<{
    code: string;
    description: string;
    basis: 'PER_CONTAINER' | 'PER_BL';
    currency: CurrencyCode;
    unitBuy: number;
    unitSell: number;
  }> = [
    { code: 'THC', description: `Terminal Handling Charge (${containerType}) — ${profile.carrierCode}`, basis: 'PER_CONTAINER', currency: 'USD', unitBuy: thc, unitSell: thc + 10 },
    { code: 'DOC', description: 'Documentation / B/L Fee', basis: 'PER_BL', currency: 'USD', unitBuy: profile.docBlUsd, unitSell: profile.docBlUsd + 5 },
    { code: 'SEAL', description: 'Container Seal Fee', basis: 'PER_CONTAINER', currency: 'USD', unitBuy: profile.sealUsd, unitSell: profile.sealUsd + 3 },
    { code: 'LSS', description: 'Low Sulphur Surcharge (LSS / EBS)', basis: 'PER_CONTAINER', currency: 'USD', unitBuy: profile.lssUsd, unitSell: profile.lssUsd + 5 },
  ];
  if (profile.cicUsd > 0) {
    lines.push({ code: 'CIC', description: 'Container Imbalance Charge (CIC)', basis: 'PER_CONTAINER', currency: 'USD', unitBuy: profile.cicUsd, unitSell: profile.cicUsd + 5 });
  }
  return lines;
}

export interface StaffQuickCreateInput {
  name: string;
  email: string;
  title: string;
  departmentId: string;
  role: RoleId;
  phone?: string;
}
