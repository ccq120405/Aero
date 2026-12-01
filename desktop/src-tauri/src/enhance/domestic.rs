use serde_yaml_ng::{Mapping, Value};

/// Domestic apps and sites the product keeps on a direct connection in rule mode.
/// `GEOSITE,cn` covers the long tail that is not listed here.
const DOMAIN_SUFFIXES: &[&str] = &[
    "douyin.com",
    "douyinvod.com",
    "douyinpic.com",
    "iesdouyin.com",
    "amemv.com",
    "snssdk.com",
    "pstatp.com",
    "byteimg.com",
    "toutiao.com",
    "ixigua.com",
    "huoshan.com",
    "jinritemai.com",
    "douyinec.com",
    "kuaishou.com",
    "gifshow.com",
    "yximgs.com",
    "ksapisrv.com",
    "xiaohongshu.com",
    "xhscdn.com",
    "qq.com",
    "wechat.com",
    "weixin.com",
    "weixinbridge.com",
    "qpic.cn",
    "qlogo.cn",
    "myqcloud.com",
    "tencent.com",
    "gtimg.com",
    "gtimg.cn",
    "idqqimg.com",
    "weibo.com",
    "weibo.cn",
    "sina.com.cn",
    "sinaimg.cn",
    "sinajs.cn",
    "immomo.com",
    "momocdn.com",
    "taobao.com",
    "tmall.com",
    "alicdn.com",
    "alibaba.com",
    "alipay.com",
    "alipayobjects.com",
    "mmstat.com",
    "baidu.com",
    "bdstatic.com",
    "bilibili.com",
    "hdslb.com",
    "163.com",
    "126.net",
    "netease.com",
    "jd.com",
    "360buyimg.com",
    "meituan.com",
    "dianping.com",
    "pinduoduo.com",
    "yangkeduo.com",
    "dingtalk.com",
    "zhihu.com",
    "iqiyi.com",
    "youku.com",
    "xiaomi.com",
    "mi.com",
    "huawei.com",
    "ctrip.com",
    "12306.cn",
    "aliyun.com",
    "sohu.com",
    "douyu.com",
    "huya.com",
];

const PROCESS_NAMES: &[&str] = &[
    "WeChat.exe",
    "Weixin.exe",
    "WeChatAppEx.exe",
    "QQ.exe",
    "QQEX.exe",
    "Tim.exe",
    "Weibo.exe",
    "douyin.exe",
    "kuaishou.exe",
    "xiaohongshu.exe",
    "AliWorkbench.exe",
    "QQLive.exe",
    "Momo.exe",
    "doudian.exe",
    "Feige.exe",
    "DingTalk.exe",
    "BaiduNetdisk.exe",
    "pinduoduo.exe",
    "WeChat",
    "QQ",
    "DingTalk",
    "QQLive",
];

/// Rule mode: domestic software and Chinese IPs go direct. Everything else uses the main node group.
/// Global mode does not consult `rules`, so this leaves it unchanged.
pub fn apply_default_route(mut config: Mapping) -> Mapping {
    let policy = main_policy(&config);
    let mut rules = Vec::with_capacity(8 + PROCESS_NAMES.len() + DOMAIN_SUFFIXES.len());
    rules.push(line("GEOIP,private,DIRECT,no-resolve"));
    for name in PROCESS_NAMES {
        rules.push(line(&format!("PROCESS-NAME,{name},DIRECT")));
    }
    for suffix in DOMAIN_SUFFIXES {
        rules.push(line(&format!("DOMAIN-SUFFIX,{suffix},DIRECT")));
    }
    rules.push(line("GEOSITE,cn,DIRECT"));
    rules.push(line("GEOIP,CN,DIRECT"));
    rules.push(line(&format!("MATCH,{policy}")));
    config.insert(Value::from("rules"), Value::Sequence(rules));
    config
}

fn line(text: &str) -> Value {
    Value::from(text)
}

fn main_policy(config: &Mapping) -> String {
    let Some(groups) = config.get(Value::from("proxy-groups")).and_then(Value::as_sequence) else {
        return "GLOBAL".into();
    };
    let parsed: Vec<Group> = groups.iter().filter_map(read_group).collect();
    let names: std::collections::HashSet<&str> = parsed.iter().map(|group| group.name.as_str()).collect();
    let mut best: Option<(u8, usize, usize)> = None;
    for (index, group) in parsed.iter().enumerate() {
        let rank = group_rank(&group.kind);
        if rank == 9 || !group.usable(&names) {
            continue;
        }
        let score = group.proxies.len() + group.providers * 8;
        let replace = match best {
            None => true,
            Some((best_rank, best_score, _)) => rank < best_rank || (rank == best_rank && score > best_score),
        };
        if replace {
            best = Some((rank, score, index));
        }
    }
    best.map(|(_, _, index)| parsed[index].name.clone()).unwrap_or_else(|| "GLOBAL".into())
}

struct Group {
    name: String,
    kind: String,
    proxies: Vec<String>,
    providers: usize,
}

impl Group {
    fn usable(&self, names: &std::collections::HashSet<&str>) -> bool {
        if self.providers > 0 {
            return true;
        }
        self.proxies.iter().any(|name| names.contains(name.as_str()) || is_real_node(name))
    }
}

fn read_group(value: &Value) -> Option<Group> {
    let map = value.as_mapping()?;
    let name = map.get(Value::from("name")).and_then(Value::as_str)?.trim();
    if name.is_empty() || is_reserved_name(name) {
        return None;
    }
    let kind = map
        .get(Value::from("type"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let proxies = map
        .get(Value::from("proxies"))
        .and_then(Value::as_sequence)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(|item| item.trim().to_owned())
                .filter(|item| !item.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let providers = map
        .get(Value::from("use"))
        .and_then(Value::as_sequence)
        .map(|items| items.iter().filter(|item| item.as_str().is_some()).count())
        .unwrap_or(0);
    Some(Group { name: name.to_owned(), kind, proxies, providers })
}

fn group_rank(kind: &str) -> u8 {
    match kind {
        "select" | "selector" => 0,
        "url-test" | "urltest" | "fallback" | "load-balance" | "loadbalance" => 1,
        _ => 9,
    }
}

fn is_reserved_name(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "global" | "direct" | "reject" | "reject-drop" | "pass" | "pass-rule" | "compatible" | "全局" | "直连" | "拒绝"
    ) || is_info_node(name)
}

fn is_real_node(name: &str) -> bool {
    !is_reserved_name(name)
}

fn is_info_node(name: &str) -> bool {
    let markers = ["账户", "剩余流量", "套餐到期", "到期时间", "官网", "客服", "流量:", "流量：", "到期:", "到期："];
    markers.iter().any(|marker| name.contains(marker))
}

#[cfg(test)]
mod tests {
    use super::apply_default_route;
    use serde_yaml_ng::{Mapping, Value};

    fn group(name: &str, kind: &str, proxies: &[&str]) -> Value {
        let mut map = Mapping::new();
        map.insert(Value::from("name"), Value::from(name));
        map.insert(Value::from("type"), Value::from(kind));
        map.insert(
            Value::from("proxies"),
            Value::Sequence(proxies.iter().copied().map(Value::from).collect()),
        );
        Value::Mapping(map)
    }

    fn rules_of(config: &Mapping) -> Vec<String> {
        config
            .get(Value::from("rules"))
            .and_then(Value::as_sequence)
            .unwrap()
            .iter()
            .map(|item| item.as_str().unwrap().to_owned())
            .collect()
    }

    #[test]
    fn rule_mode_sends_domestic_direct_and_the_rest_to_the_main_selector() {
        let mut config = Mapping::new();
        config.insert(Value::from("mode"), Value::from("rule"));
        config.insert(Value::from("rules"), Value::from("MATCH,DIRECT"));
        config.insert(
            Value::from("proxy-groups"),
            Value::Sequence(vec![
                group("广告拦截", "select", &["REJECT", "DIRECT"]),
                group("节点选择", "select", &["香港", "日本", "新加坡", "DIRECT"]),
                group("香港", "url-test", &["东京 1", "香港 1"]),
            ]),
        );

        let config = apply_default_route(config);
        let rules = rules_of(&config);

        assert_eq!(config.get(Value::from("mode")).and_then(Value::as_str), Some("rule"));
        assert_eq!(rules[0], "GEOIP,private,DIRECT,no-resolve");
        assert!(rules.iter().any(|rule| rule == "DOMAIN-SUFFIX,douyin.com,DIRECT"));
        assert!(rules.iter().any(|rule| rule == "DOMAIN-SUFFIX,qq.com,DIRECT"));
        assert!(rules.iter().any(|rule| rule == "DOMAIN-SUFFIX,taobao.com,DIRECT"));
        assert!(rules.iter().any(|rule| rule == "PROCESS-NAME,WeChat.exe,DIRECT"));
        assert!(rules.iter().any(|rule| rule == "GEOSITE,cn,DIRECT"));
        assert!(rules.iter().any(|rule| rule == "GEOIP,CN,DIRECT"));
        assert_eq!(rules.last().map(String::as_str), Some("MATCH,节点选择"));
        assert!(!rules.iter().any(|rule| rule.contains("MATCH,DIRECT")));
    }

    #[test]
    fn global_mode_value_stays_on_global() {
        let mut config = Mapping::new();
        config.insert(Value::from("mode"), Value::from("global"));
        let config = apply_default_route(config);
        assert_eq!(config.get(Value::from("mode")).and_then(Value::as_str), Some("global"));
        assert_eq!(rules_of(&config).last().map(String::as_str), Some("MATCH,GLOBAL"));
    }
}
